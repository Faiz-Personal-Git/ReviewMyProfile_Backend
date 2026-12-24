import mongoose from "mongoose";

const notificationStateSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true
        },
        readIds: {
            type: [String],
            default: []
        },
        unreadIds: {
            type: [String],
            default: []
        },
        readAllAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

const NotificationState = mongoose.model("NotificationState", notificationStateSchema);
export default NotificationState;
