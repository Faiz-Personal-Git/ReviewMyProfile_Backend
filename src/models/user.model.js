
import mongoose from "mongoose";
import {
    decryptContactString,
    emailLookupHash,
    normalizePhoneNumber,
    phoneLookupHash,
    protectContactData
} from "../utils/contactDataEncryption.js";
import {
    ALLOWED_ROLES,
    decryptRoleForUser,
    encryptRoleForUser,
    isEncryptedRole
} from "../utils/roleEncryption.js";

function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
}

async function findUserByDecryptedField(UserModel, field, expectedValue, normalize, { includePassword = false, includeSignInOtp = false, excludeUserId } = {}) {
    const options = includePassword || includeSignInOtp ? {} : { projection: { _id: 1, [field]: 1 } };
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

async function findUserByDecryptedPhone(UserModel, expectedPhone, { includePassword = false, includeSignInOtp = false, excludeUserId } = {}) {
    const options = includePassword || includeSignInOtp ? {} : { projection: { _id: 1, phone: 1, phoneCountryCode: 1 } };
    const cursor = UserModel.collection.find({}, options).batchSize(200);
    for await (const storedUser of cursor) {
        if (excludeUserId && String(storedUser._id) === String(excludeUserId)) continue;
        let phone = "";
        let countryCode = "+91";
        try {
            phone = decryptContactString(storedUser.phone || "");
            countryCode = decryptContactString(storedUser.phoneCountryCode || "+91") || "+91";
        } catch (error) {
            throw new Error("Could not decrypt a stored account phone number. Check that CONTACT_DATA_ENCRYPTION_KEY is unchanged.", { cause: error });
        }
        const fullPhone = String(phone).trim().startsWith("+") ? phone : `${countryCode}${phone}`;
        if (normalizePhoneNumber(fullPhone) !== expectedPhone) continue;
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

        phoneCountryCode: { type: String, trim: true, default: "+91", maxlength: 128 },

        profilePhoto: {
            type: String,
            trim: true,
            default: ""
        },

        legalConsentAcceptedAt: {
            type: Date,
            default: null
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

        passwordResetTokenHash: {
            type: String,
            select: false
        },

        passwordResetExpiresAt: {
            type: Date,
            select: false
        },

        signInOtpHash: { type: String, select: false },
        signInOtpExpiresAt: { type: Date, select: false },
        signInOtpAttempts: { type: Number, default: 0, select: false },
        signInOtpLastSentAt: { type: Date, select: false },

        twoFactorEnabled: { type: Boolean, default: false },
        twoFactorSecret: { type: String, select: false, default: "" },
        twoFactorPendingSecret: { type: String, select: false, default: "" },
        twoFactorPendingExpiresAt: { type: Date, select: false, default: null },
        twoFactorRecoveryCodeHashes: { type: [String], select: false, default: [] },
        twoFactorLastUsedStep: { type: Number, select: false, default: null },

        role: {
            type: String,
            default: "user",
            get(value) {
                return decryptRoleForUser(value, this._id);
            },
            validate: {
                validator(value) {
                    if (isEncryptedRole(value)) {
                        return ALLOWED_ROLES.has(decryptRoleForUser(value, this._id, { fallbackOnError: false }));
                    }
                    return ALLOWED_ROLES.has(value);
                },
                message: "Invalid user role.",
            },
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
        },

        googleId: {
            type: String,
            default: undefined,
            select: false,
            trim: true
        },

        googleEmail: {
            type: String,
            default: "",
            trim: true,
            lowercase: true
        },

        manualSegment: {
            type: String,
            enum: ["", "VIP", "Returning", "Wholesale", "At risk"],
            default: ""
        }
    },
    {
        timestamps: true
    }
);

userSchema.index({ emailLookup: 1 }, { unique: true, sparse: true });
userSchema.index({ phoneLookup: 1 }, { unique: true, sparse: true });
userSchema.index({ googleId: 1 }, { unique: true, sparse: true });
protectContactData(userSchema);

userSchema.pre("save", function setEmailLookup() {
    if (this._id && (this.isNew || this.isModified("role") || !isEncryptedRole(this.get("role", null, { getters: false })))) {
        const rawRole = this.get("role", null, { getters: false });
        const plainRole = decryptRoleForUser(rawRole, this._id);
        this.set("role", encryptRoleForUser(plainRole, this._id), { getters: false });
    }
    if (this.isNew || this.isModified("email")) {
        this.emailLookup = emailLookupHash(this.email);
    }
    if (this.isNew || this.isModified("phone") || this.isModified("phoneCountryCode")) {
        const phone = String(this.phone || "").trim();
        if (phone) {
            const fullPhone = phone.startsWith("+") ? phone : `${this.phoneCountryCode || "+91"}${phone}`;
            if (normalizePhoneNumber(fullPhone)) this.phoneLookup = phoneLookupHash(fullPhone);
            else this.set("phoneLookup", undefined);
        } else {
            this.set("phoneLookup", undefined);
        }
    }
});

userSchema.statics.findByEmail = async function findByEmail(email, { includePassword = false, includeSignInOtp = false } = {}) {
    const normalizedEmail = normalizeEmail(email);
    let query = this.findOne({ emailLookup: emailLookupHash(normalizedEmail) });
    if (includePassword) query = query.select("+password");
    if (includeSignInOtp) query = query.select("+signInOtpHash +signInOtpExpiresAt +signInOtpAttempts +signInOtpLastSentAt");
    const indexedUser = await query;
    if (indexedUser) return indexedUser;

    // Handles legacy plaintext values and encrypted values whose lookup hash is missing or stale.
    return findUserByDecryptedField(this, "email", normalizedEmail, normalizeEmail, { includePassword, includeSignInOtp });
};

userSchema.statics.existsByEmail = async function existsByEmail(email) {
    const normalizedEmail = normalizeEmail(email);
    if (await this.exists({ emailLookup: emailLookupHash(normalizedEmail) })) return true;
    return Boolean(await findUserByDecryptedField(this, "email", normalizedEmail, normalizeEmail));
};

userSchema.statics.findByPhone = async function findByPhone(phone, { includePassword = false, includeSignInOtp = false } = {}) {
    const normalizedPhone = normalizePhoneNumber(phone);
    const candidates = normalizedPhone.startsWith("+") ? [normalizedPhone] : [normalizedPhone, `+91${normalizedPhone}`];
    for (const candidate of candidates) {
        let query = this.findOne({ phoneLookup: phoneLookupHash(candidate) });
        if (includePassword) query = query.select("+password");
        if (includeSignInOtp) query = query.select("+signInOtpHash +signInOtpExpiresAt +signInOtpAttempts +signInOtpLastSentAt");
        const indexedUser = await query;
        if (indexedUser) return indexedUser;

        const legacyUser = await findUserByDecryptedPhone(this, candidate, { includePassword, includeSignInOtp });
        if (legacyUser) return legacyUser;
    }
    return null;
};

userSchema.statics.existsByPhone = async function existsByPhone(phone, { excludeUserId } = {}) {
    const normalizedPhone = normalizePhoneNumber(phone);
    const query = { phoneLookup: phoneLookupHash(normalizedPhone) };
    if (excludeUserId) query._id = { $ne: excludeUserId };
    if (await this.exists(query)) return true;

    return Boolean(await findUserByDecryptedPhone(this, normalizedPhone, { excludeUserId }));
};

const User = mongoose.model("User", userSchema);

export default User;
