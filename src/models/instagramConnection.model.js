import mongoose from "mongoose";

const instagramPostSchema = new mongoose.Schema(
    {
        id: { type: String, required: true },
        caption: { type: String, default: "" },
        mediaType: { type: String, default: "IMAGE" },
        mediaUrl: { type: String, default: "" },
        thumbnailUrl: { type: String, default: "" },
        permalink: { type: String, default: "" },
        timestamp: { type: String, default: "" },
        likeCount: { type: Number, default: 0 },
        commentsCount: { type: Number, default: 0 },
    },
    { _id: false }
);

const instagramConnectionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true,
        },
        instagramUserId: { type: String, default: "", index: true },
        username: { type: String, default: "", trim: true },
        name: { type: String, default: "", trim: true },
        biography: { type: String, default: "" },
        profilePictureUrl: { type: String, default: "" },
        followersCount: { type: Number, default: 0 },
        followsCount: { type: Number, default: 0 },
        mediaCount: { type: Number, default: 0 },
        engagementRate: { type: Number, default: 0 },
        accessToken: { type: String, default: "", select: false },
        tokenExpiresAt: { type: Date, default: null },
        posts: { type: [instagramPostSchema], default: [] },
        lastSyncedAt: { type: Date, default: null },
        connectedAt: { type: Date, default: Date.now },
    },
    { timestamps: true }
);

const InstagramConnection = mongoose.model("InstagramConnection", instagramConnectionSchema);
export default InstagramConnection;
