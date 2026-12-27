"use strict";

parserFactory.register("fictionzone.net", () => new MtlarchiveParser());

// mtlarchive.com and reader-hub.com were previous names of site

class MtlarchiveParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 3000;
    }

    parseNuxtData(dom) {
        let script = dom.querySelector("script#__NUXT_DATA__");
        if (!script?.textContent) {
            return null;
        }
        let raw = JSON.parse(script.textContent);
        if (!Array.isArray(raw) || raw.length === 0) {
            return null;
        }

        const WRAPPER_TAGS = new Set([
            "ShallowReactive",
            "Reactive",
            "Ref",
            "ShallowRef",
            "EmptyRef",
            "EmptyShallowRef"
        ]);
        let memo = new Map();

        let hydrate = (idx) => {
            if (typeof idx !== "number" || idx < 0 || idx >= raw.length) {
                return undefined;
            }
            if (memo.has(idx)) {
                return memo.get(idx);
            }
            let val = raw[idx];
            if (Array.isArray(val)) {
                if (val.length === 2 && typeof val[0] === "string" && WRAPPER_TAGS.has(val[0])) {
                    let unwrapped = typeof val[1] === "number" ? hydrate(val[1]) : undefined;
                    memo.set(idx, unwrapped);
                    return unwrapped;
                }
                let arr = [];
                memo.set(idx, arr);
                for (let item of val) {
                    arr.push(typeof item === "number" ? hydrate(item) : item);
                }
                return arr;
            }
            if (val !== null && typeof val === "object") {
                let obj = {};
                memo.set(idx, obj);
                for (let [k, v] of Object.entries(val)) {
                    obj[k] = typeof v === "number" ? hydrate(v) : v;
                }
                return obj;
            }
            return val;
        };

        return hydrate(0);
    }

    getNuxtPayload(dom) {
        let root = this.parseNuxtData(dom);
        let data = root?.data;
        if (!data || typeof data !== "object") {
            return { novel: null, chapters: [] };
        }
        let novel = null;
        let chapters = [];
        for (let [key, value] of Object.entries(data)) {
            if (key.includes("novel-chapters-") && Array.isArray(value?.list?.chapters)) {
                chapters = value.list.chapters;
            } else if (key.includes("omni-novel-") && value?.source_key) {
                novel = value;
            } else if (key.includes("novel-") && value?.slug) {
                novel = value;
            }
        }
        return { novel, chapters };
    }

    parseOmniportalUrl(urlString) {
        let segments = new URL(urlString).pathname.split("/").filter(Boolean);
        if (segments[0] === "omniportal" && segments.length >= 3) {
            return {
                sourceId: segments[1],
                sourceKey: segments[2]
            };
        }
        return null;
    }

    extractSlug(url) {
        let pathname = new URL(url).pathname;
        let segments = pathname.split("/").filter(Boolean);
        let novelIndex = segments.indexOf("novel");
        if (novelIndex !== -1 && segments[novelIndex + 1]) {
            return segments[novelIndex + 1];
        }
        return segments[segments.length - 1];
    }

    async getCookieValue(name) {
        try {
            let cookiesApi = util.isFirefox() ? browser.cookies : chrome.cookies;
            let cookie = await cookiesApi.get({ url: "https://fictionzone.net/", name });
            return cookie?.value ?? null;
        } catch {
            return null;
        }
    }

    async getTranslationPrefs() {
        let defaults = { translate: "en", engine: "google-trans" };
        let raw = await this.getCookieValue("fz_tl");
        if (!raw) {
            return defaults;
        }
        try {
            let parsed = JSON.parse(decodeURIComponent(raw));
            return {
                translate: parsed.l || defaults.translate,
                engine: parsed.e || defaults.engine
            };
        } catch {
            return defaults;
        }
    }

    async fetchApiParty(path, query) {
        let token = await this.getCookieValue("fz_access_token");
        let headers = [["x-request-time", new Date().toISOString()]];
        if (token) {
            headers.unshift(["authorization", `Bearer ${token}`]);
        }
        let options = {
            method: "POST",
            headers: {
                "Accept": "application/json",
                "Content-Type": "application/json"
            },
            credentials: "include",
            body: JSON.stringify({
                path,
                query,
                headers,
                method: "GET"
            })
        };
        return (await HttpClient.fetchJson("https://fictionzone.net/api/__api_party/fictionzone", options)).json;
    }

    async getOmniportalChapterUrls(omni, chapterUrlsUI) {
        let prefs = await this.getTranslationPrefs();
        let chapters = [];
        let page = 1;
        let hasMore = false;

        do {
            let query = {
                source_id: omni.sourceId,
                source_key: omni.sourceKey,
                translate: prefs.translate,
                engine: prefs.engine
            };
            if (page > 1) {
                query.page = String(page);
            }
            let json = await this.fetchApiParty("/omniportal/novels/chapters", query);
            let pageChapters = (json?.data?.chapters ?? []).map(c => ({
                title: c.title || `Chapter ${c.chapter_number}`,
                sourceUrl: `https://fictionzone.net/omniportal/${omni.sourceId}/${omni.sourceKey}/${c.chapter_id}`,
                isIncludeable: c.status ? c.status === "unlocked" : !c.vip
            }));
            chapters.push(...pageChapters);
            chapterUrlsUI?.showTocProgress(pageChapters);

            hasMore = Boolean(json?.data?.pagination?.has_more);
            page++;
            if (hasMore) {
                await this.rateLimitDelay();
            }
        } while (hasMore);

        return chapters;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let omni = this.parseOmniportalUrl(dom.baseURI);
        if (omni) {
            return this.getOmniportalChapterUrls(omni, chapterUrlsUI);
        }
        let { novel, chapters } = this.getNuxtPayload(dom);
        let slug = novel?.slug || this.extractSlug(dom.baseURI);
        return chapters.map(c => ({
            title: c.title,
            sourceUrl: `https://fictionzone.net/novel/${slug}/${c.chapter_id}`,
            isIncludeable: c.status ? c.status === "unlocked" : !c.vip
        }));
    }

    findContent(dom) {
        return dom.querySelector("div.chapter-content-refresh__body, div.chapter-text");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.chapter-article-title, h1.hdr-chapter");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.novel-title")
            || this.getNuxtPayload(dom).novel?.title;
    }

    extractAuthor(dom) {
        let novel = this.getNuxtPayload(dom).novel;
        if (typeof novel?.author === "string" && novel.author.trim()) {
            return novel.author.trim();
        }
        let contributors = novel?.contributors ?? [];
        let authors = contributors
            .filter(c => c.role?.toLowerCase() === "author")
            .map(c => c.name?.trim())
            .filter(Boolean);
        if (authors.length > 0) {
            return authors.join(", ");
        }
        if (contributors[0]?.name?.trim()) {
            return contributors[0].name.trim();
        }
        let authorLink = dom.querySelector("a.byline-link, dl.novel-details a.detail-link");
        return authorLink?.textContent?.trim() || super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let novel = this.getNuxtPayload(dom).novel;
        let toName = (item) => (typeof item === "string" ? item : item?.name)?.trim();
        let names = [
            ...(novel?.genres ?? []).map(toName),
            ...(novel?.tags ?? []).map(toName)
        ].filter(Boolean);
        if (names.length === 0) {
            names = [...dom.querySelectorAll(".category-row .category")]
                .map(el => el.textContent.trim())
                .filter(Boolean);
        }
        return [...new Set(names)].join(", ");
    }

    extractDescription(dom) {
        return this.getNuxtPayload(dom).novel?.synopsis?.trim()
            || dom.querySelector(".synopsis-body .text-content")?.textContent?.trim()
            || "";
    }

    decodeCoverUrl(value) {
        if (!value || typeof value !== "string") {
            return null;
        }
        let match = value.match(/\/_images\/[^/]+\/([A-Za-z0-9_-]+)/);
        if (!match && /^https?:\/\//i.test(value)) {
            return value;
        }
        let encoded = match ? match[1] : value;
        try {
            let base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
            while (base64.length % 4 !== 0) {
                base64 += "=";
            }
            let decoded = atob(base64);
            if (/^https?:\/\//i.test(decoded)) {
                return decoded;
            }
        } catch {
            // Fall through to URL resolution
        }
        return null;
    }

    findCoverImageUrl(dom) {
        let novel = this.getNuxtPayload(dom).novel;
        let fromNuxt = this.decodeCoverUrl(novel?.cover_image || novel?.image);
        if (fromNuxt) {
            return fromNuxt;
        }
        let rawSrc = dom.querySelector(".cover-image img, .novel-cover img")?.getAttribute("src")
            || dom.querySelector("meta[property='og:image']")?.getAttribute("content");
        if (!rawSrc) {
            return null;
        }
        let decoded = this.decodeCoverUrl(rawSrc);
        if (decoded) {
            return decoded;
        }
        try {
            return new URL(rawSrc, dom.baseURI).href;
        } catch {
            return rawSrc;
        }
    }
}
