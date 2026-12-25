const TEMPLATE_BANKS = {
    creator: {
        professional: [
            "{name} is a digital creator focused on {kw}. Sharing actionable insights, honest reviews, and creative collaborations with brands that value authentic storytelling.",
            "Content creator & storyteller specializing in {kw}. Partnering with forward-thinking brands to craft engaging campaigns that convert.",
            "Helping audiences discover the best of {kw}. Open for brand partnerships, UGC collaborations, and speaking opportunities."
        ],
        friendly: [
            "Hey! I'm {name} — creating daily content around {kw}. Always up for fun collabs, coffee chats, and turning good ideas into viral stories!",
            "Welcome to my corner of the internet! I share tips, behind-the-scenes, and everything {kw}. Reach out for collabs or just say hi.",
            "Passionate about {kw} and building a genuinely supportive community. Let's create something awesome together!"
        ],
        bold: [
            "{name}. Creating scroll-stopping content around {kw}. Built for brands that want attention—and results.",
            "No fluff, just real impact in {kw}. Tap in for collaborations, media kits, and brand partnerships.",
            "Turning {kw} into stories people remember. Let's build your next standout campaign."
        ],
        short: [
            "Creator focused on {kw}. Open for brand collabs & partnerships.",
            "{name} · Content, storytelling & {kw}.",
            "Sharing the best of {kw}. DM or email for collabs."
        ]
    },
    business: {
        professional: [
            "{name} leads a dedicated team delivering trusted solutions in {kw}. Focused on quality, reliability, and long-term client partnerships.",
            "Building lasting value through {kw}. We combine modern execution with personalized service to help our clients grow.",
            "Your trusted partner for {kw}. Connect directly to explore our services, catalogue, or request a tailored quote."
        ],
        friendly: [
            "Welcome! At {name}, we're passionate about {kw} and making every customer experience smooth and memorable. Let's connect!",
            "We help families and businesses with {kw}—friendly service, honest pricing, and quick support on WhatsApp.",
            "Glad you stopped by! Explore our offerings in {kw} and message us anytime for quick assistance."
        ],
        bold: [
            "Setting the benchmark in {kw}. Fast execution, sharp quality, zero compromise.",
            "{name} — built to deliver standout results in {kw}. Tap to connect, book, or order directly.",
            "Modern business, effortless service. Everything you need for {kw} in one tap."
        ],
        short: [
            "Trusted solutions in {kw}. Tap to call, WhatsApp, or book.",
            "{name} · Quality {kw} you can count on.",
            "Serving clients with excellence in {kw}."
        ]
    },
    professional: {
        professional: [
            "{name} is a dedicated specialist in {kw}. Known for clear guidance, practical strategy, and client-first service.",
            "Experienced professional offering tailored advisory and execution in {kw}. Book a slot or save my contact to connect directly.",
            "Committed to excellence in {kw}. Helping individuals and organizations make confident, informed decisions."
        ],
        friendly: [
            "Hi, I'm {name}! I help people navigate {kw} with simple, honest advice and hands-on support. Feel free to reach out!",
            "Making {kw} straightforward and stress-free. Save my contact or book a quick call whenever you need help.",
            "Always happy to connect and talk about {kw}. Let's find the right solution for you."
        ],
        bold: [
            "Precision, clarity, and results in {kw}. Connect directly to discuss your goals.",
            "{name} — your go-to expert for {kw}. One tap to call, email, or book a consultation.",
            "Solving complex {kw} challenges with sharp, practical solutions."
        ],
        short: [
            "Specialist in {kw}. Available for consultations & collaborations.",
            "{name} · Advisory & expertise in {kw}.",
            "Trusted professional for {kw}."
        ]
    }
};

function buildTemplateOptions({ name, profession, tone, keywords }) {
    const cleanName = String(name || "").trim() || "I";
    const kw = String(keywords || "").trim() || String(profession || "").trim() || "quality service";
    const profLower = String(profession || "").toLowerCase();
    const bucketKey = /creator|influencer|youtuber|blogger/.test(profLower)
        ? "creator"
        : /business|founder|shop|cafe|restaurant|store|agency|salon/.test(profLower)
            ? "business"
            : "professional";
    const toneKey = ["professional", "friendly", "bold", "short"].includes(tone) ? tone : "professional";
    const templates = TEMPLATE_BANKS[bucketKey][toneKey];

    return templates.map((tpl) => ({
        headline: `${profession || "Specialist"} · ${kw.split(",")[0].trim()}`,
        bio: tpl
            .replace(/\{name\}/g, cleanName)
            .replace(/\{kw\}/g, kw)
            .replace(/\bI is\b/g, "I am")
            .replace(/\bI leads\b/g, "We lead")
    }));
}

async function tryGemini({ name, profession, tone, keywords }) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) return null;
    const prompt = `Write 3 concise, high-converting digital business card bios (2 sentences max each) and a short 4-6 word headline for:
Name: ${name || "Professional"}
Profession/Category: ${profession || "Specialist"}
Tone: ${tone || "professional"}
Keywords/Details: ${keywords || "none provided"}

Return ONLY valid JSON array like: [{"headline":"...","bio":"..."}]`;

    for (const model of ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-latest"]) {
        const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.7 }
                })
            }
        );
        if (!res.ok) continue;
        const json = await res.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const match = text.match(/\[[\s\S]*\]/);
        if (!match) continue;
        const parsed = JSON.parse(match[0]);
        if (!Array.isArray(parsed) || !parsed.length) continue;
        return parsed
            .slice(0, 3)
            .map((item) => ({
                headline: String(item?.headline || "").trim().slice(0, 100),
                bio: String(item?.bio || "").trim().slice(0, 500)
            }))
            .filter((item) => item.bio);
    }
    return null;
}

async function tryGroq({ name, profession, tone, keywords }) {
    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) return null;
    const prompt = `Write 3 concise, high-converting digital business card bios (2 sentences max each) and a short 4-6 word headline for:
Name: ${name || "Professional"}
Profession/Category: ${profession || "Specialist"}
Tone: ${tone || "professional"}
Keywords/Details: ${keywords || "none provided"}

Return ONLY valid JSON array like: [{"headline":"...","bio":"..."}]`;

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            model: "llama-3.1-8b-instant",
            messages: [{ role: "user", content: prompt }],
            temperature: 0.7
        })
    });
    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content || "";
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed) || !parsed.length) return null;
    return parsed
        .slice(0, 3)
        .map((item) => ({
            headline: String(item?.headline || "").trim().slice(0, 100),
            bio: String(item?.bio || "").trim().slice(0, 500)
        }))
        .filter((item) => item.bio);
}

export async function generateAiBio(req, res, next) {
    try {
        const name = String(req.body?.name || "").trim().slice(0, 80);
        const profession = String(req.body?.profession || "").trim().slice(0, 80);
        const tone = String(req.body?.tone || "professional").trim().toLowerCase();
        const keywords = String(req.body?.keywords || "").trim().slice(0, 200);

        let options = null;
        let source = "templates";

        try {
            options = await tryGemini({ name, profession, tone, keywords });
            if (options) source = "gemini";
        } catch {
            // Fallback silently to next option
        }

        if (!options) {
            try {
                options = await tryGroq({ name, profession, tone, keywords });
                if (options) source = "groq";
            } catch {
                // Fallback silently to built-in smart templates
            }
        }

        if (!options) {
            options = buildTemplateOptions({ name, profession, tone, keywords });
            source = "templates";
        }

        return res.status(200).json({
            success: true,
            data: { source, options }
        });
    } catch (error) {
        next(error);
    }
}
