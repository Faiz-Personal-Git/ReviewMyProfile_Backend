import { createHmac, timingSafeEqual } from "node:crypto";
import InstagramConnection from "../models/instagramConnection.model.js";
import { configuration } from "../config/configuration.js";

function getMetaConfig() {
    const appId = String(process.env.META_APP_ID || "").trim();
    const appSecret = String(process.env.META_APP_SECRET || "").trim();
    const redirectUri = String(process.env.META_REDIRECT_URI || "").trim();
    const authUrlOverride = String(process.env.META_AUTH_URL || "").trim();
    const isUnifiedFacebookLogin = /^https:\/\/(www\.|business\.)?facebook\.com\//i.test(authUrlOverride);
    const clientUrl = String(configuration.clientUrl || "http://localhost:5173")
        .split(",")[0]
        .trim()
        .replace(/\/+$/, "");
    return {
        appId,
        appSecret,
        redirectUri,
        authUrlOverride,
        isUnifiedFacebookLogin,
        clientUrl,
        configured: Boolean(appId && appSecret && redirectUri),
    };
}

function stateSecret() {
    return String(process.env.JWT_SECRET || process.env.META_APP_SECRET || "ig-oauth-state").trim();
}

function createSignedState(userId) {
    const payload = Buffer.from(
        JSON.stringify({ uid: String(userId), exp: Date.now() + 10 * 60 * 1000 }),
        "utf8"
    ).toString("base64url");
    const sig = createHmac("sha256", stateSecret()).update(payload).digest("base64url");
    return `${payload}.${sig}`;
}

function verifySignedState(rawState) {
    const parts = String(rawState || "").split(".");
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expected = createHmac("sha256", stateSecret()).update(payload).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
        const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        if (!parsed?.uid || !parsed?.exp || Number(parsed.exp) < Date.now()) return null;
        return String(parsed.uid);
    } catch {
        return null;
    }
}

async function fetchProfileAndMedia(accessToken) {
    const profileUrl = `https://graph.instagram.com/v21.0/me?fields=user_id,username,name,biography,profile_picture_url,followers_count,follows_count,media_count&access_token=${encodeURIComponent(accessToken)}`;
    const mediaUrl = `https://graph.instagram.com/v21.0/me/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count&limit=9&access_token=${encodeURIComponent(accessToken)}`;

    const [profileRes, mediaRes] = await Promise.all([fetch(profileUrl), fetch(mediaUrl)]);
    if (!profileRes.ok) {
        const errBody = await profileRes.text().catch(() => "");
        throw new Error(`Instagram profile fetch failed (${profileRes.status}): ${errBody.slice(0, 180)}`);
    }
    const profile = await profileRes.json();
    const mediaJson = mediaRes.ok ? await mediaRes.json() : { data: [] };
    const rawPosts = Array.isArray(mediaJson?.data) ? mediaJson.data : [];

    const posts = rawPosts.map((item) => ({
        id: String(item.id || ""),
        caption: String(item.caption || "").slice(0, 300),
        mediaType: String(item.media_type || "IMAGE"),
        mediaUrl: String(item.media_url || ""),
        thumbnailUrl: String(item.thumbnail_url || item.media_url || ""),
        permalink: String(item.permalink || ""),
        timestamp: String(item.timestamp || ""),
        likeCount: Number(item.like_count || 0),
        commentsCount: Number(item.comments_count || 0),
    }));

    const followersCount = Number(profile.followers_count || 0);
    const totalEngagement = posts.reduce(
        (sum, p) => sum + Number(p.likeCount || 0) + Number(p.commentsCount || 0),
        0
    );
    const avgEngagement = posts.length > 0 ? totalEngagement / posts.length : 0;
    const engagementRate =
        followersCount > 0 ? Math.round((avgEngagement / followersCount) * 10000) / 100 : 0;

    return {
        instagramUserId: String(profile.user_id || profile.id || ""),
        username: String(profile.username || ""),
        name: String(profile.name || profile.username || ""),
        biography: String(profile.biography || ""),
        profilePictureUrl: String(profile.profile_picture_url || ""),
        followersCount,
        followsCount: Number(profile.follows_count || 0),
        mediaCount: Number(profile.media_count || posts.length || 0),
        engagementRate,
        posts,
    };
}

async function fetchUnifiedInstagramStats(fbAccessToken) {
    // 1. Try pages -> instagram_business_account
    const pagesUrl = `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,instagram_business_account{id,username,name,biography,profile_picture_url,followers_count,follows_count,media_count}&access_token=${encodeURIComponent(fbAccessToken)}`;
    const pagesRes = await fetch(pagesUrl);
    let igProfile = null;
    if (pagesRes.ok) {
        const pagesJson = await pagesRes.json();
        const pages = Array.isArray(pagesJson?.data) ? pagesJson.data : [];
        const withIg = pages.find((p) => p?.instagram_business_account?.id);
        if (withIg) igProfile = withIg.instagram_business_account;
    }

    // 2. Fallback: direct Instagram graph /me (if token is IG-scoped)
    if (!igProfile?.id) {
        return fetchProfileAndMedia(fbAccessToken);
    }

    const mediaUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(igProfile.id)}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count&limit=9&access_token=${encodeURIComponent(fbAccessToken)}`;
    const mediaRes = await fetch(mediaUrl);
    const mediaJson = mediaRes.ok ? await mediaRes.json() : { data: [] };
    const rawPosts = Array.isArray(mediaJson?.data) ? mediaJson.data : [];

    const posts = rawPosts.map((item) => ({
        id: String(item.id || ""),
        caption: String(item.caption || "").slice(0, 300),
        mediaType: String(item.media_type || "IMAGE"),
        mediaUrl: String(item.media_url || ""),
        thumbnailUrl: String(item.thumbnail_url || item.media_url || ""),
        permalink: String(item.permalink || ""),
        timestamp: String(item.timestamp || ""),
        likeCount: Number(item.like_count || 0),
        commentsCount: Number(item.comments_count || 0),
    }));

    const followersCount = Number(igProfile.followers_count || 0);
    const totalEngagement = posts.reduce(
        (sum, p) => sum + Number(p.likeCount || 0) + Number(p.commentsCount || 0),
        0
    );
    const avgEngagement = posts.length > 0 ? totalEngagement / posts.length : 0;
    const engagementRate =
        followersCount > 0 ? Math.round((avgEngagement / followersCount) * 10000) / 100 : 0;

    return {
        instagramUserId: String(igProfile.id || ""),
        username: String(igProfile.username || ""),
        name: String(igProfile.name || igProfile.username || ""),
        biography: String(igProfile.biography || ""),
        profilePictureUrl: String(igProfile.profile_picture_url || ""),
        followersCount,
        followsCount: Number(igProfile.follows_count || 0),
        mediaCount: Number(igProfile.media_count || posts.length || 0),
        engagementRate,
        posts,
    };
}

function serializeConnection(doc) {
    if (!doc) return null;
    return {
        instagramUserId: doc.instagramUserId || "",
        username: doc.username || "",
        name: doc.name || "",
        biography: doc.biography || "",
        profilePictureUrl: doc.profilePictureUrl || "",
        followersCount: Number(doc.followersCount || 0),
        followsCount: Number(doc.followsCount || 0),
        mediaCount: Number(doc.mediaCount || 0),
        engagementRate: Number(doc.engagementRate || 0),
        posts: Array.isArray(doc.posts) ? doc.posts : [],
        lastSyncedAt: doc.lastSyncedAt || null,
        connectedAt: doc.connectedAt || null,
        tokenExpiresAt: doc.tokenExpiresAt || null,
    };
}

export async function getInstagramStatus(req, res, next) {
    try {
        const cfg = getMetaConfig();
        const conn = await InstagramConnection.findOne({ userId: req.user.id }).lean();
        return res.status(200).json({
            success: true,
            data: {
                configured: cfg.configured,
                connected: Boolean(conn),
                connection: serializeConnection(conn),
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function startInstagramOAuth(req, res, next) {
    try {
        const cfg = getMetaConfig();
        if (!cfg.configured) {
            return res.status(503).json({
                success: false,
                message: "Meta Instagram API is not configured yet. Add META_APP_ID, META_APP_SECRET & META_REDIRECT_URI to backend .env.",
            });
        }
        const state = createSignedState(req.user.id);
        let authUrl = "";
        if (cfg.authUrlOverride) {
            const parsed = new URL(cfg.authUrlOverride);
            parsed.searchParams.set("state", state);
            if (!parsed.searchParams.get("redirect_uri") && cfg.redirectUri) {
                parsed.searchParams.set("redirect_uri", cfg.redirectUri);
            }
            if (!parsed.searchParams.get("response_type")) {
                parsed.searchParams.set("response_type", "code");
            }
            authUrl = parsed.toString();
        } else {
            const params = new URLSearchParams({
                client_id: cfg.appId,
                redirect_uri: cfg.redirectUri,
                response_type: "code",
                scope: "instagram_business_basic",
                state,
            });
            authUrl = `https://www.instagram.com/oauth/authorize?${params.toString()}`;
        }
        return res.status(200).json({ success: true, data: { authUrl } });
    } catch (error) {
        next(error);
    }
}

export async function handleInstagramCallback(req, res) {
    const cfg = getMetaConfig();
    const redirectBack = (query) =>
        res.redirect(302, `${cfg.clientUrl}/dashboard/creator?${query}`);

    try {
        if (req.query?.error) {
            return redirectBack("ig=cancelled");
        }
        const code = String(req.query?.code || "").trim();
        const userId = verifySignedState(req.query?.state);
        if (!code || !userId) {
            return redirectBack("ig=invalid_state");
        }
        if (!cfg.configured) {
            return redirectBack("ig=not_configured");
        }

        let accessToken = "";
        let tokenExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
        let stats = null;

        if (cfg.isUnifiedFacebookLogin) {
            // Facebook Login for Business / Unified Login token exchange
            const tokenUrl = `https://graph.facebook.com/v21.0/oauth/access_token?client_id=${encodeURIComponent(cfg.appId)}&redirect_uri=${encodeURIComponent(cfg.redirectUri)}&client_secret=${encodeURIComponent(cfg.appSecret)}&code=${encodeURIComponent(code)}`;
            const shortRes = await fetch(tokenUrl);
            if (!shortRes.ok) {
                return redirectBack("ig=token_error");
            }
            const shortJson = await shortRes.json();
            accessToken = String(shortJson?.access_token || "");
            if (!accessToken) {
                return redirectBack("ig=token_error");
            }

            // Upgrade to long-lived FB token (60 days)
            try {
                const longUrl = `https://graph.facebook.com/v21.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(cfg.appId)}&client_secret=${encodeURIComponent(cfg.appSecret)}&fb_exchange_token=${encodeURIComponent(accessToken)}`;
                const longRes = await fetch(longUrl);
                if (longRes.ok) {
                    const longJson = await longRes.json();
                    if (longJson?.access_token) {
                        accessToken = String(longJson.access_token);
                        const expiresIn = Number(longJson.expires_in || 60 * 24 * 60 * 60);
                        tokenExpiresAt = new Date(Date.now() + expiresIn * 1000);
                    }
                }
            } catch {
                // Keep short-lived token
            }

            stats = await fetchUnifiedInstagramStats(accessToken);
        } else {
            // 1. Exchange code for short-lived Instagram token
            const form = new URLSearchParams({
                client_id: cfg.appId,
                client_secret: cfg.appSecret,
                grant_type: "authorization_code",
                redirect_uri: cfg.redirectUri,
                code,
            });
            const shortRes = await fetch("https://api.instagram.com/oauth/access_token", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: form.toString(),
            });
            if (!shortRes.ok) {
                return redirectBack("ig=token_error");
            }
            const shortJson = await shortRes.json();
            accessToken = String(shortJson?.access_token || "");

            if (!accessToken) {
                return redirectBack("ig=token_error");
            }

            // 2. Upgrade to 60-day long-lived token (best effort)
            try {
                const longUrl = `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(cfg.appSecret)}&access_token=${encodeURIComponent(accessToken)}`;
                const longRes = await fetch(longUrl);
                if (longRes.ok) {
                    const longJson = await longRes.json();
                    if (longJson?.access_token) {
                        accessToken = String(longJson.access_token);
                        const expiresIn = Number(longJson.expires_in || 60 * 24 * 60 * 60);
                        tokenExpiresAt = new Date(Date.now() + expiresIn * 1000);
                    }
                }
            } catch {
                // Keep short-lived token if upgrade fails
            }

            // 3. Fetch profile + latest 9 posts + compute engagement rate
            stats = await fetchProfileAndMedia(accessToken);
        }

        await InstagramConnection.findOneAndUpdate(
            { userId },
            {
                $set: {
                    ...stats,
                    accessToken,
                    tokenExpiresAt,
                    lastSyncedAt: new Date(),
                    connectedAt: new Date(),
                },
            },
            { upsert: true, new: true }
        );

        return redirectBack("ig=connected");
    } catch {
        return redirectBack("ig=error");
    }
}

export async function syncInstagramStats(req, res, next) {
    try {
        const conn = await InstagramConnection.findOne({ userId: req.user.id }).select("+accessToken");
        if (!conn || !conn.accessToken) {
            return res.status(404).json({
                success: false,
                message: "No Instagram account connected yet.",
            });
        }

        const cfg = getMetaConfig();
        const stats = cfg.isUnifiedFacebookLogin
            ? await fetchUnifiedInstagramStats(conn.accessToken)
            : await fetchProfileAndMedia(conn.accessToken);
        Object.assign(conn, stats);
        conn.lastSyncedAt = new Date();
        await conn.save();

        return res.status(200).json({
            success: true,
            message: "Instagram stats synced.",
            data: {
                connected: true,
                connection: serializeConnection(conn),
            },
        });
    } catch (error) {
        return res.status(502).json({
            success: false,
            message: error?.message || "Could not sync Instagram stats. Try reconnecting.",
        });
    }
}

export async function disconnectInstagram(req, res, next) {
    try {
        await InstagramConnection.deleteOne({ userId: req.user.id });
        return res.status(200).json({
            success: true,
            message: "Instagram disconnected.",
        });
    } catch (error) {
        next(error);
    }
}

export async function getPublicInstagramStats(req, res, next) {
    try {
        const conn = await InstagramConnection.findOne({ userId: req.params.userId }).lean();
        if (!conn) {
            return res.status(404).json({ success: false, message: "No Instagram connected." });
        }
        return res.status(200).json({
            success: true,
            data: serializeConnection(conn),
        });
    } catch (error) {
        next(error);
    }
}
