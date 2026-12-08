
import mongoose from "mongoose";
import {
    decryptContactString,
    emailLookupHash,
    normalizePhoneNumber,
    phoneLookupHash,
    protectContactData
} from "../utils/contactDataEncryption.js";

function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
}

async function findUserByDecryptedField(UserModel, field, expectedValue, normalize, { includePassword = false, excludeUserId } = {}) {
    const options = includePassword ? {} : { projection: { _id: 1, [field]: 1 } };
    const cursor = UserModel.collection.find({}, options).batchSize(200);

    for await (const storedUser of cursor) {
        if (typeof storedUser[field] !== "string" || !storedUser[field]) continue;
        if (excludeUserId && String(storedUser._id) === String(excludeUserId)) continue;

        let storedValue;
        try {
            storedValue = decryptContactString(storedUser[field]);
        } catch (error) {
            throw new Error(
                `Could not decrypt a stored account ${field}. Check that CONTACT_DATA_ENCRYPTION_KEY is unchanged.`,
                { cause: error }
            );
        }

        if (normalize(storedValue) !== expectedValue) continue;
        const user = UserModel.hydrate(storedUser);
        user.$locals.needsContactEncryptionMigration = true;
        return user;
    }

    return null;
}

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Name is required"],
            trim: true
        },

        email: {
            type: String,
            required: [true, "Email is required"],
            lowercase: true,
            trim: true
        },

        emailLookup: {
            type: String,
            select: false
        },

        phoneLookup: {
            type: String,
            select: false
        },

        phone: {
            type: String,
            trim: true,
            default: "",
            maxlength: 512
        },

        profilePhoto: {
            type: String,
            trim: true,
            default: ""
        },

        // Public, package-specific identity for a Business Profile. Kept separate
        // from account credentials and the shared CompanyProfile document.
        businessProfile: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        },

        password: {
            type: String,
            required: [true, "Password is required"],
            minlength: 8,
            select: false
        },

        role: {
            type: String,
            enum: ["user", "admin", "superadmin"],
            default: "user"
        },

        accountType: {
            type: String,
            enum: ["standard", "business_owner", "business_employee"],
            default: "standard",
            index: true
        },

        parentBusinessOwnerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
            index: true
        },

        isActive: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true
    }
);

userSchema.index({ emailLookup: 1 }, { unique: true, sparse: true });
userSchema.index({ phoneLookup: 1 }, { unique: true, sparse: true });
protectContactData(userSchema);

userSchema.pre("save", function setEmailLookup() {
    if (this.isNew || this.isModified("email")) {
        this.emailLookup = emailLookupHash(this.email);
    }
    if (this.isNew || this.isModified("phone")) {
        if (normalizePhoneNumber(this.phone)) this.phoneLookup = phoneLookupHash(this.phone);
        else this.set("phoneLookup", undefined);
    }
});

userSchema.statics.findByEmail = async function findByEmail(email, { includePassword = false } = {}) {
    const normalizedEmail = normalizeEmail(email);
    let query = this.findOne({ emailLookup: emailLookupHash(normalizedEmail) });
    if (includePassword) query = query.select("+password");
    const indexedUser = await query;
    if (indexedUser) return indexedUser;

    // Handles legacy plaintext values and encrypted values whose lookup hash is missing or stale.
    return findUserByDecryptedField(this, "email", normalizedEmail, normalizeEmail, { includePassword });
};

userSchema.statics.existsByEmail = async function existsByEmail(email) {
    const normalizedEmail = normalizeEmail(email);
    if (await this.exists({ emailLookup: emailLookupHash(normalizedEmail) })) return true;
    return Boolean(await findUserByDecryptedField(this, "email", normalizedEmail, normalizeEmail));
};

userSchema.statics.findByPhone = async function findByPhone(phone, { includePassword = false } = {}) {
    const normalizedPhone = normalizePhoneNumber(phone);
    let query = this.findOne({ phoneLookup: phoneLookupHash(normalizedPhone) });
    if (includePassword) query = query.select("+password");
    const indexedUser = await query;
    if (indexedUser) return indexedUser;

    return findUserByDecryptedField(this, "phone", normalizedPhone, normalizePhoneNumber, { includePassword });
};

userSchema.statics.existsByPhone = async function existsByPhone(phone, { excludeUserId } = {}) {
    const normalizedPhone = normalizePhoneNumber(phone);
    const query = { phoneLookup: phoneLookupHash(normalizedPhone) };
    if (excludeUserId) query._id = { $ne: excludeUserId };
    if (await this.exists(query)) return true;

    return Boolean(await findUserByDecryptedField(
        this,
        "phone",
        normalizedPhone,
        normalizePhoneNumber,
        { excludeUserId }
    ));
};

const User = mongoose.model("User", userSchema);

export default User;
