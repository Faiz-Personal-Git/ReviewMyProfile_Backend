export async function scanBusinessCardWithGemini(req, res, next) {
    try {
        const apiKey = process.env.GEMINI_API_KEY?.trim();
        if (!apiKey) {
            return res.status(200).json({
                success: true,
                data: {
                    source: "fallback",
                    fallback: true,
                    reason: "GEMINI_API_KEY is not configured.",
                },
            });
        }

        const rawImage = String(req.body?.imageBase64 || "").trim();
        let mimeType = String(req.body?.mimeType || "image/jpeg").trim();
        let base64Data = rawImage;

        const dataUrlMatch = rawImage.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (dataUrlMatch) {
            mimeType = dataUrlMatch[1];
            base64Data = dataUrlMatch[2];
        }

        if (!base64Data || base64Data.length < 100) {
            return res.status(400).json({
                success: false,
                message: "Valid card image is required.",
            });
        }

        if (base64Data.length > 8 * 1024 * 1024) {
            return res.status(400).json({
                success: false,
                message: "Image is too large. Please upload an image under 5 MB.",
            });
        }

        const prompt = `You are a highly accurate business card OCR & extraction assistant.
Carefully read ALL text on this business card image — even if the card is tilted, rotated, photographed at an angle, on a wooden/textured background, or uses stylish fonts.

Extract the contact details and return ONLY a valid JSON object with these exact keys (use empty string "" when not present):
{
  "name": "Full name of the person (NOT the company name)",
  "designation": "Job title / role (e.g. Managing Director, Founder)",
  "company": "Company / Brand / Business name",
  "phoneCountryCode": "Country code with + (default +91 for Indian numbers)",
  "phone": "Primary mobile/phone number digits ONLY without country code",
  "secondaryPhone": "Second phone/landline number if present, else empty string",
  "email": "Email address in lowercase",
  "website": "Website URL starting with https:// if present",
  "address": "Full street address / city / PIN if present"
}`;

        const candidateModels = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-latest"];
        let result = null;
        let lastErrMsg = "";

        for (const model of candidateModels) {
            const response = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        contents: [
                            {
                                parts: [
                                    { text: prompt },
                                    {
                                        inlineData: {
                                            mimeType,
                                            data: base64Data,
                                        },
                                    },
                                ],
                            },
                        ],
                        generationConfig: {
                            temperature: 0.1,
                            responseMimeType: "application/json",
                        },
                    }),
                }
            );

            if (response.ok) {
                result = await response.json();
                break;
            }
            const errJson = await response.json().catch(() => ({}));
            lastErrMsg = errJson?.error?.message || `Gemini API error (${response.status})`;
            console.warn(`[cardScan] ${model} failed:`, lastErrMsg);
        }

        if (!result) {
            return res.status(200).json({
                success: true,
                data: {
                    source: "fallback",
                    fallback: true,
                    reason: lastErrMsg || "Gemini API unavailable.",
                },
            });
        }
        const text = result?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
            return res.status(200).json({
                success: true,
                data: {
                    source: "fallback",
                    fallback: true,
                    reason: "Could not parse Gemini response.",
                },
            });
        }

        const parsed = JSON.parse(jsonMatch[0]);
        const cleanPhone = String(parsed.phone || "").replace(/\D/g, "");
        const cleanCc = `+${String(parsed.phoneCountryCode || "+91").replace(/\D/g, "") || "91"}`;
        const websiteRaw = String(parsed.website || "").trim();
        const website = websiteRaw
            ? /^https?:\/\//i.test(websiteRaw)
                ? websiteRaw
                : `https://${websiteRaw}`
            : "";

        return res.status(200).json({
            success: true,
            data: {
                source: "gemini",
                fallback: false,
                contact: {
                    name: String(parsed.name || "").trim().slice(0, 120),
                    designation: String(parsed.designation || "").trim().slice(0, 120),
                    company: String(parsed.company || "").trim().slice(0, 120),
                    phoneCountryCode: cleanCc.slice(0, 5),
                    phone: cleanPhone.slice(0, 20),
                    secondaryPhone: String(parsed.secondaryPhone || "").trim().slice(0, 40),
                    email: String(parsed.email || "").trim().toLowerCase().slice(0, 254),
                    website: website.slice(0, 250),
                    address: String(parsed.address || "").trim().slice(0, 300),
                },
            },
        });
    } catch (error) {
        next(error);
    }
}
