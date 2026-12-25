import ReviewCard from "../models/reviewCard.model.js";
import Business from "../models/business.model.js";

function buildFallbackDraft({ businessName, rating, highlights = [], language = "en" }) {
    const name = businessName || "this place";
    const list = highlights.length > 0 ? highlights.join(", ").toLowerCase() : "";

    if (language === "hi") {
        if (rating >= 4) {
            return list
                ? `${name} में मेरा अनुभव बहुत अच्छा रहा। यहाँ की ${list} वाकई काबिले तारीफ है। जरूर विज़िट करें!`
                : `${name} में मेरा अनुभव बहुत अच्छा रहा। सर्विस और क्वालिटी दोनों बेहतरीन हैं। जरूर जाएँ!`;
        }
        return list
            ? `${name} में अनुभव ठीक-ठाक रहा। ${list} में थोड़ा और सुधार हो सकता है।`
            : `${name} में अनुभव ठीक-ठाक रहा। उम्मीद है आगे सर्विस और बेहतर होगी।`;
    }

    if (language === "hinglish") {
        if (rating >= 4) {
            return list
                ? `${name} ka experience kaafi accha raha! Especially ${list} bahut pasand aaya. Definitely recommend karunga.`
                : `${name} par bahut accha experience raha. Service aur quality dono top-notch hain, definitely visit karein!`;
        }
        return list
            ? `${name} par experience average raha. ${list} par thoda aur kaam ho sakta hai.`
            : `${name} par experience theek raha, thoda aur improvement ki zarurat hai.`;
    }

    // English
    if (rating >= 4) {
        return list
            ? `Had a wonderful experience at ${name}! Really appreciated the ${list}. Highly recommended.`
            : `Great experience at ${name}! Friendly team and reliable service. Would gladly recommend to others.`;
    }
    return list
        ? `Visited ${name} recently. There is room to improve on ${list}. Hope to see a better experience next time.`
        : `Thank you for the service at ${name}. A little more attention to detail would make the experience even better.`;
}

export async function generateCustomerReviewDraft(req, res, next) {
    try {
        const publicCode = String(req.params.publicCode || "").trim();
        const card = await ReviewCard.findOne({ publicCode }).select("businessId").lean();
        const business = card?.businessId
            ? await Business.findById(card.businessId).select("name").lean()
            : null;
        const businessName = business?.name || "this business";

        const rating = Math.max(1, Math.min(5, Number(req.body?.rating) || 5));
        const highlights = Array.isArray(req.body?.highlights)
            ? req.body.highlights.map((h) => String(h || "").trim()).filter(Boolean).slice(0, 6)
            : [];
        const language = ["en", "hi", "hinglish"].includes(req.body?.language)
            ? req.body.language
            : "en";

        const apiKey = process.env.GEMINI_API_KEY?.trim();
        if (!apiKey) {
            return res.status(200).json({
                success: true,
                data: {
                    source: "template",
                    draft: buildFallbackDraft({ businessName, rating, highlights, language }),
                },
            });
        }

        const langLabel =
            language === "hi"
                ? "natural Hindi (Devanagari script)"
                : language === "hinglish"
                    ? "casual natural Hinglish (Hindi written in English letters)"
                    : "natural everyday English";

        const prompt = `Help a real customer turn their own selected experience tags into a short, genuine, human-sounding Google review draft for "${businessName}".
Star rating chosen by customer: ${rating} out of 5.
Experience highlights chosen by customer: ${highlights.length ? highlights.join(", ") : "general visit"}.
Language: ${langLabel}.

Rules:
- Keep it 2 short sentences (under 45 words).
- Sound authentic, warm, and honest — NOT overly promotional or robotic.
- Do NOT invent specific product names, staff names, prices, or events not provided.
- Return ONLY the review text, no quotes, no hashtags, no intro.`;

        const candidateModels = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-latest"];
        for (const model of candidateModels) {
            try {
                const response = await fetch(
                    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            contents: [{ parts: [{ text: prompt }] }],
                            generationConfig: { temperature: 0.75 },
                        }),
                    }
                );
                if (!response.ok) continue;
                const json = await response.json();
                const draft = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || "")
                    .replace(/^["']|["']$/g, "")
                    .trim()
                    .slice(0, 480);
                if (draft) {
                    return res.status(200).json({
                        success: true,
                        data: { source: "gemini", draft },
                    });
                }
            } catch {
                // try next model
            }
        }

        return res.status(200).json({
            success: true,
            data: {
                source: "template",
                draft: buildFallbackDraft({ businessName, rating, highlights, language }),
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function generateOwnerReplySuggestion(req, res, next) {
    try {
        const businessName = String(req.body?.businessName || "our team").trim().slice(0, 120);
        const reviewerName = String(req.body?.reviewerName || "").trim().slice(0, 80);
        const feedback = String(req.body?.feedback || "").trim().slice(0, 1000);
        const rating = Math.max(1, Math.min(5, Number(req.body?.rating) || 5));
        const who = reviewerName ? ` ${reviewerName}` : "";

        const fallbackReply =
            rating >= 4
                ? `Thank you so much${who} for the wonderful ${rating}-star review! We're delighted you had a great experience with ${businessName} and look forward to serving you again soon.`
                : `Thank you for sharing your honest feedback${who}. We're truly sorry we didn't meet your expectations at ${businessName}. Please reach out to us directly so we can make this right for you.`;

        const apiKey = process.env.GEMINI_API_KEY?.trim();
        if (!apiKey) {
            return res.status(200).json({
                success: true,
                data: { source: "template", reply: fallbackReply },
            });
        }

        const prompt = `Write a warm, professional, concise Google review reply (2 short sentences, under 45 words) as the owner of "${businessName}".
Customer name: ${reviewerName || "Valued Customer"}.
Star rating: ${rating}/5.
Customer review: "${feedback || "Left a star rating without text"}".

Rules:
- If rating is 4-5, thank them genuinely and invite them back.
- If rating is 1-3, apologize politely, take ownership without being defensive, and invite them to contact us directly to resolve it.
- Return ONLY the reply text, no quotes or intro.`;

        const candidateModels = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-latest"];
        for (const model of candidateModels) {
            try {
                const response = await fetch(
                    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            contents: [{ parts: [{ text: prompt }] }],
                            generationConfig: { temperature: 0.65 },
                        }),
                    }
                );
                if (!response.ok) continue;
                const json = await response.json();
                const reply = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || "")
                    .replace(/^["']|["']$/g, "")
                    .trim()
                    .slice(0, 600);
                if (reply) {
                    return res.status(200).json({
                        success: true,
                        data: { source: "gemini", reply },
                    });
                }
            } catch {
                // try next model
            }
        }

        return res.status(200).json({
            success: true,
            data: { source: "template", reply: fallbackReply },
        });
    } catch (error) {
        next(error);
    }
}
