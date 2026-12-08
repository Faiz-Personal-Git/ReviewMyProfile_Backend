import "../config/configuration.js";
import mongoose from "mongoose";
import connectDB from "../config/database.js";
import User from "../models/user.model.js";
import Business from "../models/business.model.js";
import CompanyProfile from "../models/companyProfile.model.js";
import DigitalProfile from "../models/digitalProfile.model.js";
import DigitalProfileLead from "../models/digitalProfileLead.model.js";
import Order from "../models/order.model.js";
import Payment from "../models/payment.model.js";
import SafetyTag from "../models/safetyTag.model.js";
import ShippingAddress from "../models/shippingAddress.model.js";
import SocialProfile from "../models/socialProfile.model.js";
import {
    assertContactDataEncryptionConfigured,
    collectContactFieldUpdates,
    decryptContactString,
    emailLookupHash,
    normalizePhoneNumber,
    phoneLookupHash
} from "../utils/contactDataEncryption.js";

const contactModels = [
    User,
    Business,
    CompanyProfile,
    DigitalProfile,
    DigitalProfileLead,
    Order,
    Payment,
    SafetyTag,
    ShippingAddress,
    SocialProfile
];

async function ensureAccountContactsAreUnique() {
    const emails = new Set();
    const phones = new Set();
    const cursor = User.collection.find({}, { projection: { email: 1, phone: 1 } }).batchSize(200);

    for await (const user of cursor) {
        if (typeof user.email === "string") {
            const email = decryptContactString(user.email).trim().toLowerCase();
            if (email && emails.has(email)) throw new Error("Existing accounts contain duplicate email addresses; resolve them before migrating.");
            if (email) emails.add(email);
        }
        if (typeof user.phone === "string") {
            const phone = normalizePhoneNumber(decryptContactString(user.phone));
            if (phone && phones.has(phone)) throw new Error("Existing accounts contain duplicate phone numbers; resolve them before migrating.");
            if (phone) phones.add(phone);
        }
    }
}

async function encryptExistingContactData() {
    assertContactDataEncryptionConfigured();
    await connectDB();
    await ensureAccountContactsAreUnique();

    let updatedDocuments = 0;
    for (const Model of contactModels) {
        const cursor = Model.collection.find({}).batchSize(200);
        for await (const document of cursor) {
            const updates = collectContactFieldUpdates(document);
            if (Model === User && document.email) {
                updates.emailLookup = emailLookupHash(decryptContactString(document.email));
            }
            if (Model === User && document.phone) {
                const phone = normalizePhoneNumber(decryptContactString(document.phone));
                if (phone) updates.phoneLookup = phoneLookupHash(phone);
            }
            if (Object.keys(updates).length === 0) continue;

            await Model.collection.updateOne({ _id: document._id }, { $set: updates });
            updatedDocuments += 1;
        }
    }

    console.log(`Encrypted contact data in ${updatedDocuments} existing documents.`);
}

encryptExistingContactData()
    .catch((error) => {
        console.error("Contact-data encryption migration failed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.connection.close();
    });
