import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const safetyTagSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    productSlug: { type: String, required: true, enum: ["family-safety-tag", "pet-safety-tag", "vehicle-safety-tag", "luggage-safety-tag"], index: true },
    tagType: { type: String, required: true, enum: ["family", "pet", "vehicle", "luggage"] },
    tagCode: { type: String, required: true, unique: true, trim: true },
    publicCode: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, trim: true, lowercase: true, unique: true, sparse: true, match: /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, maxlength: 50 },
    qrCodeUrl: { type: String, required: true, trim: true },
    destinationUrl: { type: String, default: "", trim: true },
    profilePhoto: { type: String, default: "", trim: true },
    coverPhoto: { type: String, default: "", trim: true },
    theme: { type: String, enum: ["essential", "responder", "midnight"], default: "essential" },
    themeColor: { type: String, enum: ["#16834a", "#a3423b", "#425f93", "#827b70"], default: "#16834a" },
    builderConfig: { type: mongoose.Schema.Types.Mixed, default: null },
    status: { type: String, enum: ["pending", "active", "inactive", "lost"], default: "pending" },
    fullName: { type: String, default: "", trim: true, maxlength: 120 },
    emergencyContactName: { type: String, default: "", trim: true, maxlength: 120 },
    emergencyContactNumber: { type: String, default: "", trim: true, maxlength: 512 },
    emergencyContactNumberCountryCode: { type: String, default: "+91", trim: true, maxlength: 128 },
    secondaryEmergencyContactName: { type: String, default: "", trim: true, maxlength: 120 },
    secondaryEmergencyContactNumber: { type: String, default: "", trim: true, maxlength: 512 },
    secondaryEmergencyContactNumberCountryCode: { type: String, default: "+91", trim: true, maxlength: 128 },
    bloodGroup: { type: String, default: "", trim: true, maxlength: 12 },
    medicalConditions: { type: String, default: "", trim: true, maxlength: 1000 },
    allergies: { type: String, default: "", trim: true, maxlength: 1000 },
    currentMedications: { type: String, default: "", trim: true, maxlength: 1000 },
    importantMedicalInformation: { type: String, default: "", trim: true, maxlength: 1500 },
    petName: { type: String, default: "", trim: true, maxlength: 120 },
    petType: { type: String, default: "", trim: true, maxlength: 60 },
    breed: { type: String, default: "", trim: true, maxlength: 100 },
    ageOrDateOfBirth: { type: String, default: "", trim: true, maxlength: 40 },
    gender: { type: String, default: "", trim: true, maxlength: 40 },
    ownerName: { type: String, default: "", trim: true, maxlength: 120 },
    ownerContactNumber: { type: String, default: "", trim: true, maxlength: 512 },
    ownerContactNumberCountryCode: { type: String, default: "+91", trim: true, maxlength: 128 },
    secondaryContactNumber: { type: String, default: "", trim: true, maxlength: 512 },
    secondaryContactNumberCountryCode: { type: String, default: "+91", trim: true, maxlength: 128 },
    vaccinationInformation: { type: String, default: "", trim: true, maxlength: 1000 },
    vehicleType: { type: String, default: "", trim: true, maxlength: 80 },
    vehicleRegistrationNumber: { type: String, default: "", trim: true, maxlength: 30 },
    vehicleBrand: { type: String, default: "", trim: true, maxlength: 80 },
    vehicleModel: { type: String, default: "", trim: true, maxlength: 80 },
    vehicleColor: { type: String, default: "", trim: true, maxlength: 60 },
    preferredContactMethod: { type: String, default: "call", enum: ["call", "sms", "whatsapp", "email"] },
    contactNumber: { type: String, default: "", trim: true, maxlength: 512 },
    contactNumberCountryCode: { type: String, default: "+91", trim: true, maxlength: 128 },
    emailAddress: { type: String, default: "", trim: true, lowercase: true, maxlength: 512 },
    luggageType: { type: String, default: "", trim: true, maxlength: 80 },
    luggageColor: { type: String, default: "", trim: true, maxlength: 60 },
    luggageBrand: { type: String, default: "", trim: true, maxlength: 80 },
    identificationDetails: { type: String, default: "", trim: true, maxlength: 1000 },
    additionalNotes: { type: String, default: "", trim: true, maxlength: 1500 },
    shippingAddressId: { type: mongoose.Schema.Types.ObjectId, ref: "ShippingAddress", default: null }
}, { timestamps: true });

safetyTagSchema.index({ userId: 1, productSlug: 1, orderId: 1 }, { unique: true });
protectContactData(safetyTagSchema);

const SafetyTag = mongoose.model("SafetyTag", safetyTagSchema);
export default SafetyTag;
