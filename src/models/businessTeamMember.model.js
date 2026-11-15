import mongoose from "mongoose";

const businessTeamMemberSchema = new mongoose.Schema({
    ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    employeeUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "CompanyProfile", required: true, index: true },
    profileId: { type: mongoose.Schema.Types.ObjectId, ref: "DigitalProfile", default: null },
    status: { type: String, enum: ["pending_payment", "active", "suspended"], default: "pending_payment" },
    designation: { type: String, default: "", trim: true, maxlength: 120 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true });

businessTeamMemberSchema.index({ ownerUserId: 1, companyId: 1, employeeUserId: 1 }, { unique: true });

const BusinessTeamMember = mongoose.model("BusinessTeamMember", businessTeamMemberSchema);
export default BusinessTeamMember;
