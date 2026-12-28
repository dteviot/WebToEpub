// Ai generated Gemini
"use strict";

parserFactory.register("misonovel.com", () => new MisoNovelParser());

class MisoNovelParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 3000;
    }

    async getChapterUrls(dom) {
        let baseUri = dom.baseURI || "https://misonovel.com";
        let bookSlug = MisoNovelParser.extractBookSlug(baseUri);
        let chapterSection = dom.querySelector("section#chapters");
        if ((chapterSection == null) && (bookSlug != null) && MisoNovelParser.isChapterUrl(baseUri)) {
            let bookUrl = new URL(`/book/${bookSlug}`, baseUri).href;
            dom = (await HttpClient.wrapFetch(bookUrl)).responseXML;
            chapterSection = dom.querySelector("section#chapters");
        }
        return MisoNovelParser.extractChaptersFromDom(dom, chapterSection, bookSlug);
    }

    static extractBookSlug(url) {
        try {
            let match = new URL(url).pathname.match(/^\/book\/([^/]+)/);
            return match ? match[1] : null;
        } catch {
            return null;
        }
    }

    static isChapterUrl(url) {
        try {
            return /^\/book\/[^/]+\/chapter\/\d+\/?$/.test(new URL(url).pathname);
        } catch {
            return false;
        }
    }

    static extractChaptersFromDom(dom, chapterSection, bookSlug) {
        let baseUri = dom.baseURI || "https://misonovel.com";
        let container = chapterSection || dom;
        let links = [...container.querySelectorAll("a[href*='/chapter/']")];
        let seen = new Set();
        let chapters = [];

        for (let i = 0; i < links.length; ++i) {
            let a = links[i];
            let href = a.getAttribute("href");
            if (!href) {
                continue;
            }
            let parsed;
            try {
                parsed = new URL(href, baseUri);
            } catch {
                continue;
            }
            let match = parsed.pathname.match(/^\/book\/([^/]+)\/chapter\/(\d+)\/?$/);
            if (!match) {
                continue;
            }
            if ((bookSlug != null) && (match[1] !== bookSlug)) {
                continue;
            }
            let normalizedUrl = `${parsed.origin}${parsed.pathname}`;
            if (seen.has(normalizedUrl)) {
                continue;
            }
            seen.add(normalizedUrl);
            chapters.push({
                sourceUrl: normalizedUrl,
                title: MisoNovelParser.extractChapterLinkTitle(a, match[2]),
                chapterNum: parseInt(match[2], 10),
                order: i
            });
        }

        chapters.sort((a, b) => (a.chapterNum - b.chapterNum) || (a.order - b.order));
        return chapters.map(({ sourceUrl, title }) => ({ sourceUrl, title }));
    }

    static extractChapterLinkTitle(link, fallbackNumber) {
        let wrapper = link.firstElementChild;
        if (wrapper && (wrapper.tagName === "SPAN") && (wrapper.children.length >= 2)) {
            let numText = wrapper.children[0].textContent.trim();
            let titleText = wrapper.children[1].textContent.trim();
            if (titleText) {
                if (numText && !MisoNovelParser.titleStartsWithNumber(titleText, numText)) {
                    return `Chapter ${numText}: ${titleText}`;
                }
                return titleText;
            }
            if (numText) {
                return `Chapter ${numText}`;
            }
        }
        let clone = link.cloneNode(true);
        util.removeChildElementsMatchingSelector(clone, "time");
        let text = clone.textContent.replace(/\s+/g, " ").trim();
        return text || `Chapter ${fallbackNumber}`;
    }

    static titleStartsWithNumber(titleText, numText) {
        let escaped = numText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`^(?:(?:chapter|ch\\.?)\\s*${escaped}(?:\\b|$)|${escaped}\\s*[:.\\-–—])`, "i").test(titleText);
    }

    static getJsonLdBook(dom) {
        let scripts = [...dom.querySelectorAll("script[type='application/ld+json']")];
        for (let script of scripts) {
            try {
                let data = JSON.parse(script.textContent);
                let items = Array.isArray(data?.["@graph"]) ? data["@graph"] : [data];
                let book = items.find(
                    item => (item?.["@type"] === "Book")
                        && !String(item?.["@id"] || "").endsWith("#original-work")
                );
                if (book) {
                    return book;
                }
            } catch {
                // ignore malformed JSON-LD blocks
            }
        }
        return null;
    }

    findContent(dom) {
        return dom.querySelector("article div[translate='yes']")
            || dom.querySelector("main div[translate='yes']");
    }

    findChapterTitle(dom) {
        return dom.querySelector("article h1");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("main article h1")
            || dom.querySelector("article h1")
            || dom.querySelector("h1")
            || MisoNovelParser.getJsonLdBook(dom)?.name
            || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        let metaAuthor = dom.querySelector("meta[property='book:author']")?.getAttribute("content")?.trim();
        if (metaAuthor) {
            return metaAuthor;
        }
        let jsonLdAuthor = MisoNovelParser.getJsonLdBook(dom)?.author;
        if ((typeof jsonLdAuthor === "string") && jsonLdAuthor.trim()) {
            return jsonLdAuthor.trim();
        }
        if (jsonLdAuthor?.name && String(jsonLdAuthor.name).trim()) {
            return String(jsonLdAuthor.name).trim();
        }
        for (let dt of dom.querySelectorAll("aside dl dt")) {
            if (dt.textContent.trim().toLowerCase() === "author") {
                let dd = dt.nextElementSibling;
                if (dd && (dd.tagName === "DD") && dd.textContent.trim()) {
                    return dd.textContent.trim();
                }
            }
        }
        return super.extractAuthor(dom);
    }

    extractDescription(dom) {
        let paragraphs = [...dom.querySelectorAll("section[aria-labelledby='book-description-title'] p")]
            .map(p => p.textContent.trim())
            .filter(Boolean);
        if (paragraphs.length > 0) {
            return paragraphs.join("\n\n");
        }
        let jsonLdDesc = MisoNovelParser.getJsonLdBook(dom)?.description;
        if ((typeof jsonLdDesc === "string") && jsonLdDesc.trim()) {
            return jsonLdDesc.trim();
        }
        return "";
    }

    extractSubject(dom) {
        let seen = new Set();
        let subjects = [];
        for (let el of dom.querySelectorAll("ul[aria-label='Genres'] a, ul[aria-label='Tags'] a")) {
            let text = el.textContent.trim();
            if (text && !seen.has(text)) {
                seen.add(text);
                subjects.push(text);
            }
        }
        if (subjects.length > 0) {
            return subjects.join(", ");
        }
        let genres = MisoNovelParser.getJsonLdBook(dom)?.genre;
        if (Array.isArray(genres) && (genres.length > 0)) {
            return genres.map(g => String(g).trim()).filter(Boolean).join(", ");
        }
        return "";
    }

    findCoverImageUrl(dom) {
        let baseUri = dom.baseURI || "https://misonovel.com";
        let jsonLdImage = MisoNovelParser.getJsonLdBook(dom)?.image;
        if ((typeof jsonLdImage === "string") && jsonLdImage.trim()) {
            return MisoNovelParser.resolveCoverUrl(jsonLdImage.trim(), baseUri);
        }
        let coverImg = dom.querySelector("main aside img, aside img");
        if (coverImg) {
            let src = coverImg.getAttribute("src") || coverImg.src;
            if (src) {
                return MisoNovelParser.resolveCoverUrl(src, baseUri);
            }
        }
        return dom.querySelector("meta[property='og:image']")?.getAttribute("content") || null;
    }

    static resolveCoverUrl(rawUrl, baseUri) {
        try {
            let parsed = new URL(rawUrl, baseUri);
            if (parsed.pathname === "/_next/image") {
                let inner = parsed.searchParams.get("url");
                if (inner) {
                    return new URL(inner, parsed.origin).href;
                }
            }
            return parsed.href;
        } catch {
            return rawUrl;
        }
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, "[data-signup-gate-wall]");
        super.removeUnwantedElementsFromContentElement(element);
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("section[aria-labelledby='book-description-title'] p")];
    }
}
