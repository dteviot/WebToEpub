"use strict";

parserFactory.register("lightnovelstranslations.com", () => new LightNovelsTranslationsParser());

class LightNovelsTranslationsParser extends WordpressBaseParser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let volumes = [...dom.querySelectorAll("section.lnt-volume")];
        if (volumes.length === 0) {
            return this.extractChaptersFromContainer(dom);
        }

        let chapters = [];
        let visitedUrls = new Set();

        for (let volume of volumes) {
            let volumeId = volume.getAttribute("data-volume");
            let volumeUrl = volume.querySelector("h3.lnt-volume-heading a")?.href;
            let panel = volumeId ? dom.querySelector(`#lnt-volume-${volumeId}`) : null;
            let isLoaded = panel?.getAttribute("data-loaded") === "1";

            if (!isLoaded && volumeUrl && !visitedUrls.has(volumeUrl)) {
                visitedUrls.add(volumeUrl);
                if (chapters.length > 0) {
                    await this.rateLimitDelay();
                }
                let volDom = (await HttpClient.wrapFetch(volumeUrl)).responseXML;
                panel = volumeId ? volDom.querySelector(`#lnt-volume-${volumeId}`) : volDom;
            }

            while (panel) {
                let pageChapters = this.extractChaptersFromContainer(panel);
                chapters.push(...pageChapters);
                chapterUrlsUI?.showTocProgress(pageChapters);

                let nextUrl = this.findNextPageUrl(panel);
                if (!nextUrl || visitedUrls.has(nextUrl)) {
                    break;
                }
                visitedUrls.add(nextUrl);
                await this.rateLimitDelay();
                let nextDom = (await HttpClient.wrapFetch(nextUrl)).responseXML;
                panel = volumeId ? nextDom.querySelector(`#lnt-volume-${volumeId}`) : null;
            }
        }

        return chapters;
    }

    extractChaptersFromContainer(container) {
        return [...container.querySelectorAll("li.chapter-item")]
            .map(li => {
                let a = li.querySelector("a");
                if (!a?.href) {
                    return null;
                }
                let chapter = util.hyperLinkToChapter(a);
                chapter.isIncludeable = !li.classList.contains("lock");
                return chapter;
            })
            .filter(Boolean);
    }

    findNextPageUrl(panel) {
        return [...panel.querySelectorAll("nav.lnt-page-nav a.lnt-page-link")]
            .find(a => /next/i.test(a.textContent))?.href ?? null;
    }

    findContent(dom) {
        return dom.querySelector("div.text_story");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("div.novel_title h3");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.novel_info");
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div.novel_text")];
    }

    extractAuthor(dom) {
        let items = [...dom.querySelectorAll("div.novel_detail_info > ul > li")];
        let authorEl = items.find(li => /^\s*Author:/i.test(li.textContent)) || items[0];
        if (authorEl) {
            return authorEl.textContent.replace(/^\s*Author:\s*/i, "").trim();
        }
        return super.extractAuthor(dom);
    }
}
