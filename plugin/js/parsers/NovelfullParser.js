"use strict";

parserFactory.register("allnovel.org", () => new NovelfullParser());
parserFactory.register("allnovelbin.net", () => new NovelfullParser());
parserFactory.register("allnovelfull.app", () => new NovelfullParser());
parserFactory.register("allnovelfull.com", () => new NovelfullParser());
//dead url
parserFactory.registerDeadSite("allnovelfull.org", () => new NovelfullParser());
parserFactory.register("allnovelfull.net", () => new NovelfullParser());
parserFactory.register("allnovelnext.com", () => new NovelfullParser());
parserFactory.register("all-novelfull.net", () => new NovelfullParser());
parserFactory.register("boxnovelfull.com", () => new NovelfullParser());
//dead url
parserFactory.registerDeadSite("freenovelsread.com", () => new NovelfullParser());
parserFactory.register("freewn.com", () => new NovelfullParser());
parserFactory.register("novel-bin.com", () => new NovelHyphenBinParser());
parserFactory.register("novel-bin.net", () => new NovelHyphenBinParser());
parserFactory.register("novel-bin.org", () => new NovelHyphenBinParser());
parserFactory.register("novel-next.com", () => new NovelfullParser());
//dead url
parserFactory.registerDeadSite("novel35.com", () => new Novel35Parser());
parserFactory.register("novelactive.org", () => new NovelfullParser());
parserFactory.register("novelbin.com", () => new NovelbinParser());
parserFactory.register("novelbin.me", () => new NovelfullParser());
parserFactory.register("novelbin.net", () => new NovelfullParser());
parserFactory.register("novelbin.org", () => new NovelfullParser());
parserFactory.register("noveldrama.org", () => new NovelfullParser());
//dead url
parserFactory.registerDeadSite("novelebook.net", () => new NovelfullParser());
parserFactory.register("novelfull.com", () => new NovelfullParser());
parserFactory.register("novelfull.net", () => new NovelfullNetParser());
parserFactory.register("novelfullbook.com", () => new NovelfullParser());
parserFactory.register("novelfulll.com", () => new NovelfullParser());
//dead url
parserFactory.registerDeadSite("novelhulk.net", () => new NovelfullParser());
parserFactory.register("novellume.com", () => new NovelfullParser());
parserFactory.register("novelmax.net", () => new NovelfullParser());
parserFactory.register("novelnext.com", () => new NovelfullParser());
parserFactory.register("novelnext.dramanovels.io", () => new NovelfullParser());
parserFactory.register("novelnext.net", () => new NovelfullParser());
parserFactory.register("novelnextz.com", () => new NovelfullParser());
parserFactory.register("novelping.com", () => new NovelpingParser());
//dead url
parserFactory.registerDeadSite("noveltop1.org", () => new NovelfullParser());
parserFactory.register("noveltrust.net", () => new NovelfullParser());
parserFactory.register("novelusb.com", () => new NovelfullParser());
parserFactory.register("novelusb.net", () => new NovelfullParser());
parserFactory.register("novelxo.net", () => new NovelfullParser());
parserFactory.register("novlove.com", () => new NovelfullParser());
parserFactory.register("readnovelfull.me", () => new NovelfullParser());
//dead url
parserFactory.registerDeadSite("thenovelbin.org", () => new NovelfullParser());
parserFactory.register("topnovelfull.com", () => new NovelfullParser());
parserFactory.register("zinnovel.net", () => new NovelfullParser());

parserFactory.registerManualSelect("NovelNext", () => new NovelfullParser());

class NovelfullParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    // This site uses lots of hostname aliases in the chapter URLs
    // and changes them frequently.  Resulting in WtE not picking the
    // correct parser for the chapters
    // See: https://github.com/dteviot/WebToEpub/issues/1345
    async addParsersToPages(pagesToFetch) {
        for (let page of pagesToFetch) {
            page.parser = this;
        }
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        return this.getChapterUrlsFromMultipleTocPages(
            dom,
            this.extractPartialChapterList,
            this.getUrlsOfTocPages,
            chapterUrlsUI,
        );
    }

    getUrlsOfTocPages(dom) {
        let link = dom.querySelector("li.last a");
        let urls = [];
        if (link != null) {
            let limit = link.getAttribute("data-page");
            // data-page / page_num are 0-indexed; page is 1-indexed (novelfull.com)
            let pageIsOneIndexed = false;
            if (limit == null) {
                let url = new URL(link.href);
                if (url.searchParams.has("page")) {
                    limit = url.searchParams.get("page");
                    pageIsOneIndexed = true;
                } else {
                    limit = url.searchParams.get("page_num") || null;
                }
            }
            limit = pageIsOneIndexed ? parseInt(limit || "0") : parseInt(limit || "-1") + 1;
            // page 1 is already extracted from the initial TOC dom
            for (let i = 2; i <= limit; ++i) {
                urls.push(NovelfullParser.buildUrlForTocPage(link, i));
            }
        }
        return urls;
    }

    static buildUrlForTocPage(link, i) {
        let hostname = link.hostname;
        if (hostname === "freenovelsread.com") {
            link.pathname = link.pathname.split("/")[1] + "/" + i;
        } else if (hostname === "novelfulll.com") {
            link.search = `?page_num=${i}`;
        } else {
            link.search = `?page=${i}&per-page=50`;
        }
        return link.href;
    }

    extractPartialChapterList(dom) {
        if (!dom.querySelector("ul")) {
            let templateElement = dom.querySelector("template");
            return [...templateElement.content.querySelectorAll("li a")].map((link) =>
                util.hyperLinkToChapter(link),
            );
        }
        return [...dom.querySelectorAll("ul.list-chapter a")].map((link) =>
            util.hyperLinkToChapter(link),
        );
    }

    // returns the element holding the story content in a chapter
    findContent(dom) {
        return dom.querySelector("#chr-content") || dom.querySelector("#chapter-content");
    }

    // title of the story  (not to be confused with title of each chapter)
    extractTitleImpl(dom) {
        return dom.querySelector("h3.title");
    }

    extractAuthor(dom) {
        let items = [...dom.querySelectorAll("ul.info-meta li")]
            .filter((u) => u.querySelector("h3")?.textContent === "Author:")
            .map((u) => u.querySelector("a")?.textContent);
        return 0 < items.length ? items[0] : super.extractAuthor(dom);
    }

    preprocessRawDom(dom) {
        this.tagWatermark(dom);
    }

    findChapterTitle(dom) {
        return dom.querySelector("h2").textContent;
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.book");
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div.desc-text, div.info")];
    }

    tagWatermark(dom) {
        const watermark = this.findWatermark(dom);
        if (watermark) {
            let paragraphs = [...dom.querySelectorAll("p")].filter((p) =>
                p.textContent.includes(watermark),
            );
            for (let p of paragraphs) {
                p.textContent = p.textContent.replace(watermark, "");
                p.appendChild(this.makeSpanWithWatermark(dom, watermark));
            }
        }
    }

    findWatermark(dom) {
        const searchToken = "original11Content.replace(\"";
        const script = [...dom.querySelectorAll("script")]
            .filter((s) => s.innerHTML.includes(searchToken))
            .map((s) => s.innerHTML)[0];
        if (!script) {
            return null;
        }
        const line = script.substring(script.indexOf(searchToken) + searchToken.length);
        return line.substring(0, line.indexOf("\""));
    }

    makeSpanWithWatermark(dom, watermark) {
        let span = dom.createElement("span");
        span.textContent = watermark;
        span.id = "span";
        span.hidden = true;
        return span;
    }
}

class Novel35Parser extends NovelfullParser {
    constructor() {
        super();
    }

    getUrlsOfTocPages(dom) {
        let urls = [];
        let paginateUrls = [...dom.querySelectorAll("ul.pagination li a:not([rel])")];
        if (0 < paginateUrls.length) {
            let url = new URL(paginateUrls.pop().href);
            let maxPage = url.searchParams.get("page");
            for (let i = 2; i <= maxPage; ++i) {
                url.searchParams.set("page", i);
                urls.push(url.href);
            }
        }
        return urls;
    }

    findContent(dom) {
        return dom.querySelector("div.chapter-content");
    }

    findChapterTitle(dom) {
        return dom.querySelector("div.chapter-title").textContent;
    }
}

class NovelHyphenBinParser extends NovelfullParser {
    constructor() {
        super();
    }

    extractSubject(dom) {
        let genres = [...dom.querySelectorAll(".info > li:nth-child(2) a")];

        let tagHeader = dom.querySelector(".info > li:nth-child(3) h3");
        if (tagHeader.textContent == "Tag:") {
            let tags = [...dom.querySelectorAll(".info > li:nth-child(3) a")];
            return [...genres, ...tags].map((e) => e.textContent).join(", ");
        }

        return genres.map((e) => e.textContent).join(", ");
    }

    removeUnwantedElementsFromContentElement(element) {
        let marks = [...element.querySelectorAll(".novel_online, .unlock-buttons")];
        for (let mark of marks) {
            mark.nextSibling.nextSibling.remove();
            mark.remove();
        }
        super.removeUnwantedElementsFromContentElement(element);
    }
}

class NovelbinParser extends NovelfullParser {
    constructor() {
        super();
    }

    async getChapterUrls(dom) {
        let url = new URL(dom.baseURI);
        let slug = url.pathname.split("/").filter((a) => a != "");
        slug = slug[slug.length - 1];
        let tocHtml = (await HttpClient.wrapFetch("https://novelbin.com/ajax/chapter-archive?novelId=" + slug)).responseXML;
        let chapters = this.extractPartialChapterList(tocHtml);
        return chapters;
    }

    extractSubject(dom) {
        let genres = [...dom.querySelectorAll(".info > li:nth-child(2) a")];
        let tags = [...dom.querySelectorAll(".tag-container a")];
        return [...genres, ...tags].map((e) => e.textContent).join(", ");
    }

    extractPublisher() {
        return "NovelBin";
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, ".unlock-buttons");
        super.removeUnwantedElementsFromContentElement(element);
    }
}

// novelbin.com -> novelarrow.com -> novelping.com, which is back on Novelbin's layout
// See: https://github.com/dteviot/WebToEpub/issues/3012
class NovelpingParser extends NovelbinParser {
    constructor() {
        super();
    }

    async getChapterUrls(dom) {
        let tocUrl = new URL("/ajax/chapter-archive", dom.baseURI);
        tocUrl.searchParams.set("novelId", NovelpingParser.novelSlug(dom.baseURI));
        let tocHtml = (await HttpClient.wrapFetch(tocUrl.href)).responseXML;
        return this.extractPartialChapterList(tocHtml);
    }

    // link text also holds the comment count, so use the title attribute
    extractPartialChapterList(dom) {
        return [...dom.querySelector("template").content.querySelectorAll("li a")]
            .map(link => ({
                sourceUrl: link.href,
                title: link.title,
                newArc: null
            }));
    }

    // ToC is /novel/<slug> or /book/<slug>, chapters are /book/<slug>/<chapter>
    static novelSlug(url) {
        return new URL(url).pathname.split("/").filter(s => s != "")[1];
    }

    extractPublisher() {
        return "NovelPing";
    }

    findChapterTitle(dom) {
        return dom.querySelector("a.chr-title .chr-text, a.chr-title") || super.findChapterTitle(dom);
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeElements(element.querySelectorAll("[style*=\"display:none\"], [hidden=\"\"]"));
        util.removeChildElementsMatchingSelector(element, ".js-ad-slot");
        super.removeUnwantedElementsFromContentElement(element);
    }
}

class NovelfullNetParser extends NovelfullParser {
    constructor() {
        super();
        this.minimumThrottle = 3000;
    }

    getInformationEpubItemChildNodes(dom) {
        let nodes = [...dom.querySelectorAll(".m-book1 .txt, #novel-summary-inner")];
        return nodes.length > 0 ? nodes : super.getInformationEpubItemChildNodes(dom);
    }

    getUrlsOfTocPages(dom) {
        let tocPages = dom.querySelectorAll("select#indexselect option");
        let urls = [];
        for (let tocPage of tocPages) {
            let path = tocPage.getAttribute("data-url");
            if (tocPage.selected || !path) {
                continue;
            }
            let url = new URL(path, dom.baseURI);
            if (url.origin === new URL(dom.baseURI).origin) {
                urls.push(url.href);
            }
        }

        return urls;
    }
    extractPartialChapterList(dom) {
        return [...dom.querySelectorAll("#list-chapter ul.ul-list5 a.con, ul#idData.ul-list5 a.con")].map((link) =>
            util.hyperLinkToChapter(link),
        );
    }
    static buildUrlForTocPage(link, i) {
        link.search = `?page_num=${i}`;
        return link.href;
    }

    extractTitleImpl(dom) {
        return dom.querySelector("a.truyen-title") || dom.querySelector("h1.tit");
    }

    findChapterTitle(dom) {
        return dom.querySelector("span.chapter-heading-text")?.textContent || super.findChapterTitle(dom);
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.pic");
    }

    extractAuthor(dom) {
        let items = [...dom.querySelectorAll("div.item")]
            .filter((u) => u.querySelector("span")?.getAttribute("title") === "Author")
            .map((u) => u.querySelector("a.a1")?.textContent.trim())
            .filter(Boolean);
        return 0 < items.length ? items[0] : super.extractAuthor(dom);
    }

    extractDescription(dom) {
        let info_div = dom.querySelector("div#novel-summary-inner.inner");
        if (!info_div) {
            return super.extractDescription(dom);
        }
        let text = [...info_div.querySelectorAll("p")]
            .map((paragraph) => paragraph.textContent.trim())
            .join("\n\n");

        return text;
    }

    // extractSubject -> for tags metadata
    extractSubject(dom) {
        let [genre_div] = [...dom.querySelectorAll("div.item")].filter(
            (u) => u.querySelector("span")?.getAttribute("title") === "Genre",
        );

        if (!genre_div) {
            return super.extractSubject(dom);
        }
        let tags = [...genre_div.querySelectorAll("div.right a")].map((u) => u.textContent);
        return tags.join(", ");
    }
}
