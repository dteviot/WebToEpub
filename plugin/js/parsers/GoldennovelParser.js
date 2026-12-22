"use strict";

parserFactory.register("goldennovel.com", () => new GoldennovelParser());

class GoldennovelParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let toc = dom.querySelector("ul.np-toc");
        let chapters = toc ? util.hyperlinksToChapterList(toc) : [];
        let pageLinks = [...dom.querySelectorAll("nav.np-toc__pager a.page-numbers:not(.next)")];
        let lastPage = Math.max(1, ...pageLinks.map(a => parseInt(a.textContent, 10)).filter(n => !isNaN(n)));
        if (pageLinks.length > 0 && lastPage > 1) {
            for (let page = 2; page <= lastPage; ++page) {
                let url = new URL(pageLinks[0].href);
                url.searchParams.set("chpage", page);
                let pageDom = (await HttpClient.fetchHtml(url.href)).responseXML;
                let pageToc = pageDom.querySelector("ul.np-toc");
                let partial = pageToc ? util.hyperlinksToChapterList(pageToc) : [];
                if (chapterUrlsUI && partial.length > 0) {
                    chapterUrlsUI.showTocProgress(partial);
                }
                chapters = chapters.concat(partial);
            }
        }
        return chapters;
    }

    findContent(dom) {
        return dom.querySelector("div.np-chapter__content");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.np-chapter__title");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.np-novel__title");
    }

    extractAuthor(dom) {
        let authorLink = dom.querySelector("ul.np-novel__facts a[href*='/author/']");
        return authorLink ? authorLink.textContent.trim() : super.extractAuthor(dom);
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.np-novel__cover");
    }
}
