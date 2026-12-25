import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import UserSession from "../models/userSession.model.js";
import UserActivityEvent from "../models/userActivityEvent.model.js";
import User from "../models/user.model.js";
import { configuration } from "../config/configuration.js";

const MAX_BATCH_EVENTS = 30;
const ALLOWED_EVENT_TYPES = new Set(["screen", "action", "search", "heartbeat"]);
const LIVE_WINDOW_MS = 5 * 60 * 1000;

function cleanStr(value, max = 160) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
}

function cleanPath(value) {
  const raw = cleanStr(value, 300);
  if (!raw) return "/";
  const pathOnly = raw.split("?")[0].split("#")[0];
  return pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
}

function parseUserAgent(ua = "") {
  const agent = String(ua || "");
  let type = "desktop";
  if (/ipad|tablet|playbook|silk/i.test(agent)) type = "tablet";
  else if (/mobi|android|iphone|ipod|blackberry|iemobile|opera mini/i.test(agent)) type = "mobile";

  let os = "Unknown OS";
  if (/windows nt 10/i.test(agent)) os = "Windows 10/11";
  else if (/windows nt/i.test(agent)) os = "Windows";
  else if (/mac os x/i.test(agent)) os = "macOS";
  else if (/android/i.test(agent)) os = "Android";
  else if (/iphone|ipad|ipod/i.test(agent)) os = "iOS";
  else if (/linux/i.test(agent)) os = "Linux";

  let browser = "Browser";
  const edge = agent.match(/Edg\/(\d+)/);
  const chrome = agent.match(/Chrome\/(\d+)/);
  const firefox = agent.match(/Firefox\/(\d+)/);
  const safari = agent.match(/Version\/(\d+).*Safari/);
  if (edge) browser = `Edge ${edge[1]}`;
  else if (chrome) browser = `Chrome ${chrome[1]}`;
  else if (firefox) browser = `Firefox ${firefox[1]}`;
  else if (safari) browser = `Safari ${safari[1]}`;

  return { type, os, browser };
}

function extractClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return cleanStr(forwarded.split(",")[0], 64);
  }
  return cleanStr(req.ip || req.socket?.remoteAddress || "", 64);
}

function extractLocationFromHeaders(req) {
  const country = cleanStr(
    req.headers["cf-ipcountry"] ||
      req.headers["x-vercel-ip-country"] ||
      req.headers["x-country-code"] ||
      "",
    80
  );
  const region = cleanStr(
    req.headers["x-vercel-ip-country-region"] || req.headers["cf-region"] || "",
    80
  );
  const city = cleanStr(
    req.headers["x-vercel-ip-city"] || req.headers["cf-ipcity"] || "",
    80
  );
  const ip = extractClientIp(req);
  const isLocal = !ip || ip === "::1" || ip === "127.0.0.1" || ip.startsWith("::ffff:127.");
  return {
    country: country || (isLocal ? "Local" : ""),
    region,
    city: city ? decodeURIComponent(city) : isLocal ? "Localhost" : "",
    ip: isLocal ? "127.0.0.1" : ip,
  };
}

function resolveOptionalUserId(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 2048 || !configuration.jwtSecret) return null;
  try {
    const decoded = jwt.verify(token, configuration.jwtSecret, { algorithms: ["HS256"] });
    if (decoded?.sub && mongoose.isValidObjectId(decoded.sub)) {
      return new mongoose.Types.ObjectId(decoded.sub);
    }
  } catch {
    return null;
  }
  return null;
}

function inferSection(path) {
  if (path.startsWith("/dashboard")) return "dashboard";
  if (path.startsWith("/products") || path.startsWith("/cart") || path.startsWith("/payment")) return "store";
  if (path.startsWith("/signin") || path.startsWith("/signup") || path.startsWith("/forgot-password") || path.startsWith("/reset-password")) return "auth";
  if (path.startsWith("/blogs")) return "blogs";
  if (path === "/" || path.startsWith("/collections") || path.startsWith("/contact")) return "marketing";
  return "public-profile";
}

function formatUserRef(user) {
  if (!user) return null;
  return {
    id: String(user._id || user.id),
    name: user.name || "Unnamed User",
    email: user.email || "",
    phone: user.phone || "",
    role: user.role || "user",
    profilePhoto: user.profilePhoto || "",
  };
}

function getSinceDate(daysParam) {
  const allowed = [1, 7, 14, 30, 90];
  const parsed = Number(daysParam);
  const days = allowed.includes(parsed) ? parsed : 30;
  return { days, since: new Date(Date.now() - days * 24 * 60 * 60 * 1000) };
}

/**
 * POST /api/v1/activity/track
 * Public endpoint with optional Bearer JWT (works for guests & logged-in users).
 * Accepts JSON batches of up to 30 events.
 */
export async function trackActivityBatch(req, res) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const sessionId = cleanStr(body.sessionId, 120);
    const visitorId = cleanStr(body.visitorId, 120);
    const rawEvents = Array.isArray(body.events) ? body.events.slice(0, MAX_BATCH_EVENTS) : [];

    if (!sessionId || !visitorId || rawEvents.length === 0) {
      return res.status(200).json({ success: true, accepted: 0 });
    }

    const userId = resolveOptionalUserId(req);
    const ua = parseUserAgent(req.headers["user-agent"]);
    const headerLoc = extractLocationFromHeaders(req);
    const now = new Date();

    const sanitizedEvents = [];
    let activeDelta = 0;
    let screenDelta = 0;
    let touchesDashboard = false;
    let lastPath = "";

    for (const item of rawEvents) {
      if (!item || typeof item !== "object") continue;
      const type = cleanStr(item.type, 20);
      if (!ALLOWED_EVENT_TYPES.has(type)) continue;

      const path = cleanPath(item.path);
      const durationSeconds = Math.max(0, Math.min(3600, Math.round(Number(item.durationSeconds || 0))));
      const section = cleanStr(item.section, 60) || inferSection(path);
      const occurredAtRaw = item.occurredAt ? new Date(item.occurredAt) : now;
      const occurredAt =
        Number.isNaN(occurredAtRaw.getTime()) ||
        occurredAtRaw.getTime() > now.getTime() + 60_000 ||
        occurredAtRaw.getTime() < now.getTime() - 24 * 60 * 60 * 1000
          ? now
          : occurredAtRaw;

      if (path.startsWith("/dashboard")) touchesDashboard = true;
      lastPath = path;

      if (type === "screen") screenDelta += 1;
      if (type === "heartbeat" || type === "screen") {
        // Clamp active increment per event so forged payloads cannot skew totals
        activeDelta += Math.min(durationSeconds, 120);
      }

      sanitizedEvents.push({
        sessionId,
        visitorId,
        user: userId,
        type,
        path,
        screenName: cleanStr(item.screenName, 160),
        section,
        dashboardTab: cleanStr(item.dashboardTab, 80),
        label: cleanStr(item.label, 200),
        durationSeconds,
        occurredAt,
      });
    }

    if (sanitizedEvents.length === 0) {
      return res.status(200).json({ success: true, accepted: 0 });
    }

    const clientMeta = body.meta && typeof body.meta === "object" ? body.meta : {};
    const updateDoc = {
      $set: {
        lastSeenAt: now,
        exitPath: lastPath || "/",
        "device.type": ua.type,
        "device.os": ua.os,
        "device.browser": ua.browser,
        "device.screen": cleanStr(clientMeta.screen, 40),
        "device.language": cleanStr(clientMeta.language, 24),
        "device.appVersion": cleanStr(clientMeta.appVersion || "web-1.0", 60),
      },
      $setOnInsert: {
        sessionId,
        visitorId,
        startedAt: sanitizedEvents[0].occurredAt || now,
        entryPath: sanitizedEvents[0].path || "/",
        referrer: cleanStr(clientMeta.referrer, 500),
        utmSource: cleanStr(clientMeta.utmSource, 120),
        utmMedium: cleanStr(clientMeta.utmMedium, 120),
        utmCampaign: cleanStr(clientMeta.utmCampaign, 160),
        location: headerLoc,
      },
      $inc: {
        activeSeconds: Math.min(activeDelta, 300),
        screenCount: screenDelta,
        eventCount: sanitizedEvents.length,
      },
    };

    const existingSession = await UserSession.findOne({ sessionId }).select("user").lean();
    if (existingSession?.user && userId && String(existingSession.user) !== String(userId)) {
      // Never overwrite another user's session if the browser switched accounts on the same tab
      return res.status(200).json({ success: true, accepted: 0, ignored: "session_owner_mismatch" });
    }

    if (userId) {
      updateDoc.$set.user = userId;
      updateDoc.$set.isAuthenticated = true;
    }
    if (touchesDashboard) {
      updateDoc.$set.isDashboardSession = true;
    }

    await UserSession.updateOne({ sessionId }, updateDoc, { upsert: true });

    // Skip storing repetitive heartbeat docs with 0 info in event log to keep DB light;
    // keep screen, action, search, and dashboard heartbeats with duration > 0.
    const eventsToPersist = sanitizedEvents.filter(
      (ev) => ev.type !== "heartbeat"
    );
    if (eventsToPersist.length > 0) {
      await UserActivityEvent.insertMany(eventsToPersist, { ordered: false });
    }

    // Backfill user on earlier guest events from the same session after login
    if (userId) {
      UserActivityEvent.updateMany(
        { sessionId, user: null },
        { $set: { user: userId } }
      ).catch(() => {});
    }

    return res.status(200).json({ success: true, accepted: sanitizedEvents.length });
  } catch (error) {
    // Tracking should never cause noisy 500 errors for end users
    console.error("Activity tracking error:", error?.message || error);
    return res.status(200).json({ success: false, accepted: 0 });
  }
}

/**
 * GET /api/v1/admin/site-activity/overview?days=30&type=all&search=&page=1&limit=20
 */
export async function getSiteActivityOverview(req, res, next) {
  try {
    const { days, since } = getSinceDate(req.query.days);
    const filterType = cleanStr(req.query.type || "all", 20);
    const search = cleanStr(req.query.search || "", 120);
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.max(5, Math.min(50, Number(req.query.limit) || 20));
    const liveSince = new Date(Date.now() - LIVE_WINDOW_MS);

    const sessionQuery = { lastSeenAt: { $gte: since } };
    if (filterType === "users") sessionQuery.isAuthenticated = true;
    else if (filterType === "guests") sessionQuery.isAuthenticated = false;
    else if (filterType === "dashboard") sessionQuery.isDashboardSession = true;

    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const matchedUsers = await User.find({ name: regex }).select("_id").limit(50);
      const userIds = matchedUsers.map((u) => u._id);
      sessionQuery.$or = [
        { entryPath: regex },
        { exitPath: regex },
        { "location.city": regex },
        { "location.country": regex },
        { "device.browser": regex },
        { "device.os": regex },
        ...(userIds.length ? [{ user: { $in: userIds } }] : []),
      ];
    }

    const [
      liveNow,
      summaryAgg,
      totalFiltered,
      sessions,
      topPages,
      topDashboardTabs,
      topActions,
      topSearches,
      devices,
      locations,
      userSummariesRaw,
    ] = await Promise.all([
      UserSession.countDocuments({ lastSeenAt: { $gte: liveSince } }),
      UserSession.aggregate([
        { $match: { lastSeenAt: { $gte: since } } },
        {
          $group: {
            _id: null,
            totalSessions: { $sum: 1 },
            totalScreenViews: { $sum: "$screenCount" },
            totalActiveSeconds: { $sum: "$activeSeconds" },
            avgActiveSeconds: { $avg: "$activeSeconds" },
            dashboardSessions: { $sum: { $cond: ["$isDashboardSession", 1, 0] } },
            uniqueVisitors: { $addToSet: "$visitorId" },
            uniqueUsers: { $addToSet: "$user" },
          },
        },
      ]),
      UserSession.countDocuments(sessionQuery),
      UserSession.find(sessionQuery)
        .sort({ lastSeenAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("user", "name email phone role profilePhoto"),
      UserActivityEvent.aggregate([
        { $match: { type: "screen", occurredAt: { $gte: since } } },
        {
          $group: {
            _id: "$path",
            views: { $sum: 1 },
            avgDuration: { $avg: "$durationSeconds" },
            totalDuration: { $sum: "$durationSeconds" },
            section: { $first: "$section" },
          },
        },
        { $sort: { views: -1 } },
        { $limit: 12 },
      ]),
      UserActivityEvent.aggregate([
        {
          $match: {
            type: "screen",
            section: "dashboard",
            dashboardTab: { $ne: "" },
            occurredAt: { $gte: since },
          },
        },
        {
          $group: {
            _id: { path: "$path", tab: "$dashboardTab" },
            views: { $sum: 1 },
            totalDuration: { $sum: "$durationSeconds" },
          },
        },
        { $sort: { views: -1 } },
        { $limit: 10 },
      ]),
      UserActivityEvent.aggregate([
        { $match: { type: "action", label: { $ne: "" }, occurredAt: { $gte: since } } },
        {
          $group: {
            _id: "$label",
            count: { $sum: 1 },
            lastPath: { $last: "$path" },
          },
        },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
      UserActivityEvent.aggregate([
        { $match: { type: "search", label: { $ne: "" }, occurredAt: { $gte: since } } },
        { $group: { _id: { $toLower: "$label" }, count: { $sum: 1 }, label: { $first: "$label" } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
      UserSession.aggregate([
        { $match: { lastSeenAt: { $gte: since } } },
        { $group: { _id: "$device.type", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      UserSession.aggregate([
        { $match: { lastSeenAt: { $gte: since } } },
        {
          $group: {
            _id: { country: "$location.country", city: "$location.city" },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
      UserSession.aggregate([
        { $match: { user: { $ne: null }, lastSeenAt: { $gte: since } } },
        {
          $group: {
            _id: "$user",
            sessions: { $sum: 1 },
            screenViews: { $sum: "$screenCount" },
            totalActiveSeconds: { $sum: "$activeSeconds" },
            lastSeenAt: { $max: "$lastSeenAt" },
            lastDevice: { $first: "$device" },
            lastLocation: { $first: "$location" },
          },
        },
        { $sort: { lastSeenAt: -1 } },
        { $limit: 50 },
      ]),
    ]);

    const userIdsForSummary = userSummariesRaw.map((u) => u._id);
    const userDocs = userIdsForSummary.length
      ? await User.find({ _id: { $in: userIdsForSummary } }).select("name email phone role profilePhoto")
      : [];
    const userMap = new Map(userDocs.map((u) => [String(u._id), u]));

    const users = userSummariesRaw.map((row) => ({
      user: formatUserRef(userMap.get(String(row._id))) || { id: String(row._id), name: "Deleted User" },
      sessions: row.sessions,
      screenViews: row.screenViews,
      totalActiveSeconds: row.totalActiveSeconds,
      lastSeenAt: row.lastSeenAt,
      device: row.lastDevice,
      location: row.lastLocation,
      isLive: row.lastSeenAt && new Date(row.lastSeenAt) >= liveSince,
    }));

    const summary = summaryAgg[0] || {};
    const loggedInUsersCount = (summary.uniqueUsers || []).filter(Boolean).length;

    return res.status(200).json({
      success: true,
      data: {
        days,
        kpis: {
          liveNow,
          totalSessions: summary.totalSessions || 0,
          totalScreenViews: summary.totalScreenViews || 0,
          totalActiveSeconds: Math.round(summary.totalActiveSeconds || 0),
          avgActiveSeconds: Math.round(summary.avgActiveSeconds || 0),
          dashboardSessions: summary.dashboardSessions || 0,
          uniqueVisitors: (summary.uniqueVisitors || []).length,
          loggedInUsers: loggedInUsersCount,
        },
        sessions: sessions.map((s) => ({
          sessionId: s.sessionId,
          visitorId: s.visitorId,
          user: formatUserRef(s.user),
          isAuthenticated: s.isAuthenticated,
          isDashboardSession: s.isDashboardSession,
          startedAt: s.startedAt,
          lastSeenAt: s.lastSeenAt,
          isLive: s.lastSeenAt >= liveSince,
          activeSeconds: s.activeSeconds,
          screenCount: s.screenCount,
          eventCount: s.eventCount,
          entryPath: s.entryPath,
          exitPath: s.exitPath,
          referrer: s.referrer,
          utmSource: s.utmSource,
          device: s.device,
          location: s.location,
        })),
        pagination: {
          page,
          limit,
          total: totalFiltered,
          totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
        },
        topPages: topPages.map((p) => ({
          path: p._id,
          section: p.section,
          views: p.views,
          totalDuration: Math.round(p.totalDuration || 0),
          avgDuration: Math.round(p.avgDuration || 0),
        })),
        topDashboardTabs: topDashboardTabs.map((t) => ({
          path: t._id.path,
          tab: t._id.tab,
          views: t.views,
          totalDuration: Math.round(t.totalDuration || 0),
        })),
        topActions: topActions.map((a) => ({ label: a._id, count: a.count, lastPath: a.lastPath })),
        topSearches: topSearches.map((s) => ({ query: s.label, count: s.count })),
        devices: devices.map((d) => ({ type: d._id || "unknown", count: d.count })),
        locations: locations.map((l) => ({
          country: l._id.country || "Unknown",
          city: l._id.city || "",
          count: l.count,
        })),
        users,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/admin/site-activity/users/:userId?days=30
 * Matches the detailed per-user view (Sessions, Activity, Screens, Top actions, Searches, Locations).
 */
export async function getUserSiteActivity(req, res, next) {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ success: false, message: "Invalid user ID" });
    }
    const { days, since } = getSinceDate(req.query.days);
    const uid = new mongoose.Types.ObjectId(userId);
    const liveSince = new Date(Date.now() - LIVE_WINDOW_MS);

    const [user, sessions, events, screens, topActions, searches, locations] = await Promise.all([
      User.findById(uid).select("name email phone role profilePhoto"),
      UserSession.find({ user: uid, lastSeenAt: { $gte: since } })
        .sort({ startedAt: -1 })
        .limit(50),
      UserActivityEvent.find({ user: uid, occurredAt: { $gte: since } })
        .sort({ occurredAt: -1 })
        .limit(100),
      UserActivityEvent.aggregate([
        { $match: { user: uid, type: "screen", occurredAt: { $gte: since } } },
        {
          $group: {
            _id: { path: "$path", tab: "$dashboardTab" },
            views: { $sum: 1 },
            totalDuration: { $sum: "$durationSeconds" },
            lastVisitedAt: { $max: "$occurredAt" },
            section: { $first: "$section" },
          },
        },
        { $sort: { views: -1 } },
        { $limit: 40 },
      ]),
      UserActivityEvent.aggregate([
        { $match: { user: uid, type: "action", label: { $ne: "" }, occurredAt: { $gte: since } } },
        { $group: { _id: "$label", count: { $sum: 1 }, lastAt: { $max: "$occurredAt" } } },
        { $sort: { count: -1 } },
        { $limit: 30 },
      ]),
      UserActivityEvent.aggregate([
        { $match: { user: uid, type: "search", label: { $ne: "" }, occurredAt: { $gte: since } } },
        { $group: { _id: { $toLower: "$label" }, query: { $first: "$label" }, count: { $sum: 1 }, lastAt: { $max: "$occurredAt" } } },
        { $sort: { count: -1 } },
        { $limit: 30 },
      ]),
      UserSession.aggregate([
        { $match: { user: uid, lastSeenAt: { $gte: since } } },
        {
          $group: {
            _id: { country: "$location.country", city: "$location.city" },
            sessions: { $sum: 1 },
            lastSeenAt: { $max: "$lastSeenAt" },
          },
        },
        { $sort: { sessions: -1 } },
      ]),
    ]);

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const totalScreenViews = sessions.reduce((acc, s) => acc + (s.screenCount || 0), 0);
    const totalActiveSeconds = sessions.reduce((acc, s) => acc + (s.activeSeconds || 0), 0);
    const lastSeenSession = sessions[0] || null;

    return res.status(200).json({
      success: true,
      data: {
        days,
        user: formatUserRef(user),
        kpis: {
          sessions: sessions.length,
          screenViews: totalScreenViews,
          totalActiveSeconds,
          lastSeenAt: lastSeenSession?.lastSeenAt || null,
          lastDevice: lastSeenSession?.device || null,
          lastLocation: lastSeenSession?.location || null,
          isLive: Boolean(lastSeenSession && lastSeenSession.lastSeenAt >= liveSince),
        },
        sessions: sessions.map((s) => ({
          sessionId: s.sessionId,
          startedAt: s.startedAt,
          lastSeenAt: s.lastSeenAt,
          isLive: s.lastSeenAt >= liveSince,
          activeSeconds: s.activeSeconds,
          screenCount: s.screenCount,
          entryPath: s.entryPath,
          exitPath: s.exitPath,
          device: s.device,
          location: s.location,
        })),
        activity: events.map((e) => ({
          id: String(e._id),
          sessionId: e.sessionId,
          type: e.type,
          path: e.path,
          screenName: e.screenName,
          section: e.section,
          dashboardTab: e.dashboardTab,
          label: e.label,
          durationSeconds: e.durationSeconds,
          occurredAt: e.occurredAt,
        })),
        screens: screens.map((s) => ({
          path: s._id.path,
          tab: s._id.tab || "",
          section: s.section,
          views: s.views,
          totalDuration: Math.round(s.totalDuration || 0),
          lastVisitedAt: s.lastVisitedAt,
        })),
        topActions: topActions.map((a) => ({ label: a._id, count: a.count, lastAt: a.lastAt })),
        searches: searches.map((s) => ({ query: s.query, count: s.count, lastAt: s.lastAt })),
        locations: locations.map((l) => ({
          country: l._id.country || "Unknown",
          city: l._id.city || "",
          sessions: l.sessions,
          lastSeenAt: l.lastSeenAt,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/admin/site-activity/sessions/:sessionId
 * Step-by-step visit replay timeline.
 */
export async function getSessionReplay(req, res, next) {
  try {
    const sessionId = cleanStr(req.params.sessionId, 120);
    if (!sessionId) {
      return res.status(400).json({ success: false, message: "Invalid session ID" });
    }

    const [session, events] = await Promise.all([
      UserSession.findOne({ sessionId }).populate("user", "name email phone role profilePhoto"),
      UserActivityEvent.find({ sessionId }).sort({ occurredAt: 1 }).limit(300),
    ]);

    if (!session) {
      return res.status(404).json({ success: false, message: "Session not found" });
    }

    return res.status(200).json({
      success: true,
      data: {
        session: {
          sessionId: session.sessionId,
          visitorId: session.visitorId,
          user: formatUserRef(session.user),
          isAuthenticated: session.isAuthenticated,
          isDashboardSession: session.isDashboardSession,
          startedAt: session.startedAt,
          lastSeenAt: session.lastSeenAt,
          activeSeconds: session.activeSeconds,
          screenCount: session.screenCount,
          entryPath: session.entryPath,
          exitPath: session.exitPath,
          referrer: session.referrer,
          utmSource: session.utmSource,
          utmMedium: session.utmMedium,
          utmCampaign: session.utmCampaign,
          device: session.device,
          location: session.location,
        },
        timeline: events.map((e) => ({
          id: String(e._id),
          type: e.type,
          path: e.path,
          screenName: e.screenName,
          section: e.section,
          dashboardTab: e.dashboardTab,
          label: e.label,
          durationSeconds: e.durationSeconds,
          occurredAt: e.occurredAt,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
}
