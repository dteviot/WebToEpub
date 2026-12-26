"use strict";

parserFactory.register("deviantart.com", () => new DeviantArtParser());

class DeviantArtParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1500;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let chapters = this.extractPartialChapterList(dom);
        let urlsOfTocPages = this.getUrlsOfTocPages(dom);
        if (urlsOfTocPages.length > 0) {
            chapters = await this.getChaptersFromAllTocPages(
                chapters,
                d => this.extractPartialChapterList(d),
                urlsOfTocPages,
                chapterUrlsUI
            );
        }

        // Deduplicate across pages while preserving order
        let seen = new Set();
        chapters = chapters.filter(ch => {
            if (!ch.sourceUrl || seen.has(ch.sourceUrl)) {
                return false;
            }
            seen.add(ch.sourceUrl);
            return true;
        });

        if (chapters.length === 0 && dom.baseURI.includes("/art/")) {
            let title = this.extractTitleImpl(dom)?.textContent?.trim()
                || dom.querySelector("meta[property='og:title']")?.content?.replace(/\s+by\s+.+\s+on\s+DeviantArt$/i, "")?.trim()
                || dom.baseURI.split("/").pop();
            chapters.push({ sourceUrl: dom.baseURI, title, newArc: null });
        }
        return chapters;
    }

    extractPartialChapterList(dom) {
        let parsedBase = new URL(dom.baseURI);
        let pathParts = parsedBase.pathname.split("/").filter(Boolean);
        let galleryUser = (pathParts.length >= 2 && (pathParts[1] === "gallery" || pathParts[1] === "favourites"))
            ? pathParts[0].toLowerCase()
            : null;

        let links = [
            ...dom.querySelectorAll("a[data-hook='deviation_link'], div.folderview-art a.torpedo-thumb-link")
        ];
        if (links.length === 0) {
            let container = dom.querySelector("main") || dom;
            links = [...container.querySelectorAll("a[href*='/art/']")].filter(a => {
                let href = a.href || "";
                if (!href || href.includes("#")) {
                    return false;
                }
                if (galleryUser && pathParts[1] === "gallery") {
                    try {
                        let u = new URL(href);
                        let p = u.pathname.split("/").filter(Boolean);
                        if (p.length >= 2 && p[1] === "art" && p[0].toLowerCase() !== galleryUser) {
                            return false;
                        }
                    } catch {
                        return false;
                    }
                }
                return true;
            });
        }

        let seen = new Set();
        let chapters = [];
        for (let link of links) {
            let cleanUrl = (link.href || "").split("#")[0];
            if (!cleanUrl || seen.has(cleanUrl)) {
                continue;
            }
            seen.add(cleanUrl);
            chapters.push(DeviantArtParser.linkToChapter(link, cleanUrl));
        }
        return chapters;
    }

    getUrlsOfTocPages(dom) {
        let baseUrl = new URL(dom.baseURI);
        let pageLinks = [...dom.querySelectorAll("a[href*='page=']")];
        let maxPage = 1;
        for (let a of pageLinks) {
            try {
                let u = new URL(a.href, baseUrl.href);
                if (u.pathname !== baseUrl.pathname) {
                    continue;
                }
                let p = parseInt(u.searchParams.get("page"), 10);
                if (Number.isFinite(p) && p > maxPage) {
                    maxPage = p;
                }
            } catch {
                // ignore invalid URLs
            }
        }
        if (maxPage <= 1) {
            return [];
        }
        let urls = [];
        for (let p = 2; p <= maxPage; p++) {
            let u = new URL(baseUrl.href);
            u.protocol = "https:";
            u.searchParams.set("page", String(p));
            urls.push(u.href);
        }
        return urls;
    }

    static linkToChapter(link, cleanUrl) {
        let rawTitle = (link.getAttribute("aria-label")
            || link.getAttribute("title")
            || link.textContent
            || (cleanUrl || link.href).split("/").pop()
            || "").replace(/\s+/g, " ").trim();
        let title = rawTitle.replace(/\s+by\s+.+?,\s*(?:visual art|literature|deviation)$/i, "").trim() || rawTitle;
        return {
            sourceUrl: cleanUrl || link.href,
            title,
            newArc: null
        };
    }

    findContent(dom) {
        let literature = dom.querySelector(
            "[data-testid='deviation-literature'], [data-hook='deviation_literature'], div.legacy-journal, div[class*='literature']"
        );
        if (literature) {
            return literature;
        }
        let stage = dom.querySelector("div[data-hook='art_stage'], div.dev-view-deviation");
        if (stage != null) {
            DeviantArtParser.removeUnwantedImages(stage);
            return stage;
        }

        // Modern DeviantArt art page: locate the main artwork image
        let h1Title = dom.querySelector("h1")?.textContent?.trim();
        let wixImages = [...dom.querySelectorAll("img[src*='wixmp.com']")];
        let mainImg = (h1Title && wixImages.find(img => (img.getAttribute("alt") || "").trim() === h1Title))
            || dom.querySelector("img[fetchpriority='high']")
            || wixImages[0];
        if (mainImg) {
            let container = dom.createElement("div");
            let cloned = mainImg.cloneNode(true);
            container.appendChild(cloned);
            return container;
        }
        let ogImage = dom.querySelector("meta[property='og:image']")?.getAttribute("content");
        if (ogImage) {
            let container = dom.createElement("div");
            let img = dom.createElement("img");
            img.src = ogImage;
            container.appendChild(img);
            return container;
        }
        return null;
    }

    findChapterTitle(dom, webPage) {
        return dom.querySelector("h1[data-hook='deviation_title'], [data-hook='deviation_title'], h1")
            || webPage?.title
            || null;
    }

    static removeUnwantedImages(content) {
        let images = [...content.querySelectorAll("img")];
        if (images.length <= 1) {
            return;
        }
        let wanted = content.querySelector("img.dev-content-full, img[fetchpriority='high']") || images[0];
        for (let i of images) {
            if (i !== wanted) {
                i.remove();
            }
        }
    }

    extractTitleImpl(dom) {
        let el = dom.querySelector("h1[data-hook='deviation_title'], div.folderview-top h1, h1");
        if (el && el.textContent.trim()) {
            return el;
        }
        let ogTitle = dom.querySelector("meta[property='og:title']")?.content?.trim();
        if (ogTitle) {
            return ogTitle.replace(/\s+by\s+.+\s+on\s+DeviantArt$/i, "").trim();
        }
        return super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        let authorLabel = dom.querySelector("a[data-hook='user_link'], a.username, a.user-link");
        if (authorLabel?.textContent?.trim()) {
            return authorLabel.textContent.trim();
        }
        let ogTitle = dom.querySelector("meta[property='og:title']")?.content || "";
        let match = ogTitle.match(/\s+by\s+(.+?)\s+on\s+DeviantArt$/i);
        return match ? match[1].trim() : super.extractAuthor(dom);
    }

    findCoverImageUrl(dom) {
        return dom.querySelector("meta[property='og:image']")?.content || null;
    }
}
