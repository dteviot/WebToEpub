// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("e-hentai.org", () => new EHentaiParser());

class EHentaiParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 2000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let chapters = this.extractPartialChapterList(dom);
        let urlsOfTocPages = this.getUrlsOfTocPages(dom);
        if (urlsOfTocPages.length > 0) {
            chapters = await this.getChaptersFromAllTocPages(
                chapters,
                this.extractPartialChapterList,
                urlsOfTocPages,
                chapterUrlsUI
            );
        }
        return chapters;
    }

    extractPartialChapterList(dom) {
        let links = [...dom.querySelectorAll("#gdt a[href*='/s/']")];
        let seen = new Set();
        let chapters = [];
        for (let a of links) {
            if (!a.href || seen.has(a.href)) {
                continue;
            }
            seen.add(a.href);
            let match = a.href.match(/-(\d+)$/);
            let pageNum = match ? match[1] : String(chapters.length + 1);
            chapters.push({
                sourceUrl: a.href,
                title: `Page ${pageNum}`
            });
        }
        return chapters;
    }

    getUrlsOfTocPages(dom) {
        let pageLinks = [...dom.querySelectorAll("table.ptt a[href*='?p=']")];
        let maxPage = 0;
        for (let a of pageLinks) {
            let match = a.href.match(/[?&]p=(\d+)/);
            if (match) {
                let p = parseInt(match[1], 10);
                if (p > maxPage) {
                    maxPage = p;
                }
            }
        }
        if (maxPage <= 0) {
            return [];
        }
        let urls = [];
        for (let p = 1; p <= maxPage; p++) {
            let u = new URL(dom.baseURI);
            u.searchParams.set("p", String(p));
            urls.push(u.href);
        }
        return urls;
    }

    findContent(dom) {
        let img = dom.querySelector("img#img");
        if (!img) {
            return null;
        }
        let container = dom.createElement("div");
        let cloned = img.cloneNode(true);
        cloned.removeAttribute("onerror");
        cloned.removeAttribute("onload");
        container.appendChild(cloned);
        return container;
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1#gn, h1#gj");
    }

    extractAuthor(dom) {
        let artist = dom.querySelector("#taglist a[id^='ta_artist:'], #gdn a");
        return artist ? artist.textContent.trim() : super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let tags = [...dom.querySelectorAll("#taglist a")];
        return tags.map(t => t.textContent.trim()).filter(Boolean).join(", ");
    }

    findCoverImageUrl(dom) {
        let gd1 = dom.querySelector("#gd1 div");
        if (gd1) {
            let style = gd1.getAttribute("style") || "";
            let match = style.match(/url\(["']?([^"')]+)["']?\)/);
            if (match) {
                return match[1];
            }
        }
        return util.getFirstImgSrc(dom, "#gd1") || null;
    }
}
