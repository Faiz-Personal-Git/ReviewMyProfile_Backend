import mongoose from "mongoose";

const chatMessageSchema = new mongoose.Schema(
    {
        conversationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ChatConversation",
            required: true,
            index: true,
        },
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        senderName: {
            type: String,
            default: "",
            maxlength: 120,
        },
        senderRole: {
            type: String,
            enum: ["superadmin", "admin", "user", "business_owner", "business_employee"],
            default: "user",
        },
        text: {
            type: String,
            default: "",
            trim: true,
            maxlength: 2000,
        },
        attachments: {
            type: [
                {
                    url: { type: String, required: true },
                    name: { type: String, required: true, maxlength: 180 },
                    mimeType: { type: String, default: "" },
                    size: { type: Number, default: 0 },
                    kind: {
                        type: String,
                        enum: ["image", "document"],
                        required: true,
                    },
                },
            ],
            default: [],
        },
        replyTo: {
            messageId: {
                type: mongoose.Schema.Types.ObjectId,
                default: null,
            },
            senderName: {
                type: String,
                default: "",
                maxlength: 120,
            },
            text: {
                type: String,
                default: "",
                maxlength: 240,
            },
        },
        isDeleted: {
            type: Boolean,
            default: false,
        },
        readBy: {
            type: [String],
            default: [],
        },
    },
    { timestamps: true }
);

chatMessageSchema.index({ conversationId: 1, createdAt: -1 });

export default mongoose.model("ChatMessage", chatMessageSchema);
