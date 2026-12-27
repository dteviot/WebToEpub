"use strict";
parserFactory.register("alphapolis.co.jp", () => new AlphapolisParser());
class AlphapolisParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 15000;
    }
    async getChapterUrls(dom) {
        let menu = dom.querySelector("div.episodes, .episodes, .novel-episodes");
        let links = menu
            ? [...menu.querySelectorAll("a[href]")]
            : [...dom.querySelectorAll("a[href*='/episode/']")];
        let seen = new Set();
        let chapters = [];
        for (let a of links) {
            if (!a.href || seen.has(a.href)) {
                continue;
            }
            let title = AlphapolisParser.extractEpisodeTitle(a);
            if (title) {
                seen.add(a.href);
                chapters.push({ sourceUrl: a.href, title });
            }
        }
        return chapters;
    }

    static extractEpisodeTitle(link) {
        let titleEl = link.querySelector(".title, .episode-title");
        if (titleEl) {
            return titleEl.textContent.replace(/\s+/g, " ").trim();
        }
        let clone = link.cloneNode(true);
        util.removeChildElementsMatchingSelector(
            clone,
            ".likes, .like, .like-count, .open-date, .date, .count, .badge, .new, time, svg"
        );
        let text = clone.textContent.replace(/\s+/g, " ").trim();
        return text || (link.getAttribute("title") || "").trim();
    }
    findContent(dom) {
        return dom.querySelector("div#novelBody, #novelBoby, .novel-body");
    }
    extractTitleImpl(dom) {
        return dom.querySelector("div.content-main .title");
    }
    extractAuthor(dom) {
        let authorLink = dom.querySelector("div.author a");
        return (authorLink === null) ? super.extractAuthor(dom) : authorLink.textContent;
    }
    extractLanguage() {
        return "jp";
    }
    findChapterTitle(dom, webPage) {
        return dom.querySelector("h1.episode-title, h2.episode-title, .episode-title, .chapter-title, h1")
            || webPage?.title
            || null;
    }
    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.content-info .cover");
    }
    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div.abstract")];
    }
}
