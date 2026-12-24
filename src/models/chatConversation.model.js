import mongoose from "mongoose";

const chatConversationSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: ["support", "company_team"],
            required: true,
            index: true,
        },
        participants: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                index: true,
            },
        ],
        // Set when type === "support"
        customerUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        // Set when type === "company_team"
        companyOwnerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
            index: true,
        },
        // Sorted "idA:idB" for uniqueness of company_team pairs
        participantKey: {
            type: String,
            default: null,
        },
        status: {
            type: String,
            enum: ["open", "resolved"],
            default: "open",
            index: true,
        },
        lastMessageText: {
            type: String,
            default: "",
            maxlength: 240,
        },
        lastMessageAt: {
            type: Date,
            default: null,
            index: true,
        },
        lastSenderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        unreadCounts: {
            type: Map,
            of: Number,
            default: () => new Map(),
        },
        pinnedBy: {
            type: [String],
            default: [],
        },
        adminNote: {
            type: String,
            default: "",
            maxlength: 2000,
        },
        tags: {
            type: [String],
            default: [],
        },
    },
    { timestamps: true }
);

chatConversationSchema.index(
    { type: 1, customerUserId: 1 },
    { unique: true, partialFilterExpression: { type: "support" } }
);
chatConversationSchema.index(
    { type: 1, participantKey: 1 },
    { unique: true, partialFilterExpression: { type: "company_team" } }
);

export default mongoose.model("ChatConversation", chatConversationSchema);
