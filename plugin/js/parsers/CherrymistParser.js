"use strict";

parserFactory.register("cherrymist.cafe", () => new CherrymistParser());

class CherrymistParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 5000;
        this.tabLoader = new ChapterTabLoader();
    }

    async getChapterUrls(dom) {
        let match = new URL(dom.baseURI).pathname.match(/^\/story\/([^/|?]+)/);
        
        let storyId = null;
        if (match) {
            storyId = decodeURIComponent(match[1]);
        }

        let options = {
            method: "GET",
            credentials: "include",
            headers: {
                "Accept": "application/json",
                "Content-Type": "application/json; charset=utf-8"
            }
        };

        let storyDetail = (await HttpClient.fetchJson(`https://cherrymist.cafe/api/series/${storyId}`, options)).json;

        let chapterJson = (await HttpClient.fetchJson(`https://cherrymist.cafe/api/chapters?series_id=${storyDetail.id}`, options)).json;

        let chapterUrls = chapterJson.map((chapter) => {
            return {
                sourceUrl: `https://cherrymist.cafe/chapter/${chapter.slug}`,
                title: chapter.title,
                isIncludeable: true 
            };
        });

        return chapterUrls;
    }

    async fetchChapter(url) {
        let htmlSelector = ".rich-content";

        let document = await this.tabLoader.openChapterInTab(new URL(url), {
            timeoutMs: 30000,
            makeTabActive: true,
            customCaptureScript: {
                script: this.waitForChapterHtml,
                args: {
                    selector: htmlSelector
                },
            },
        });

        let chapterHtml = document.querySelector(htmlSelector).innerHTML;

        return this.buildChapter(chapterHtml, url);
    }

    buildChapter(chapterHtml, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);

        util.moveChildElements(util.sanitize(chapterHtml).body, newDoc.content);

        newDoc.content.querySelectorAll("[style]").forEach(el => {
            el.removeAttribute("style");
        });

        newDoc.content.querySelectorAll("span[class^='tx-']").forEach(el => el.remove());

        return newDoc.dom;
    }

    waitForChapterHtml = ({ selector }) => {
        return new Promise((resolve) => {
            const observer = new MutationObserver(checkContent);

            observer.observe(document.documentElement, {
                childList: true,
                subtree: true,
                characterData: true,
                attributes: true,
                attributeFilter: ["class"],
            });

            checkContent();

            function checkContent() {
                const content = document.querySelector(selector);
                if (!content?.textContent.trim()) {
                    console.log(content);
                    return;
                }

                const html = content.outerHTML;
                console.log(content);

                observer.disconnect();
                resolve(html);
            }
        });
    };

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".text-3xl");
    }

    extractDescription(dom) {
        return dom.querySelector(".rich-content").textContent.trim();
    }
}