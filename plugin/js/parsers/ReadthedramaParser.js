"use strict";

parserFactory.register("readthedrama.com", () => new ReadthedramaParser());

/**
 * Parser for http://readthedrama.com/.
 */
class ReadthedramaParser extends Parser { // eslint-disable-line no-unused-vars
    static CHAPTER_KEY = "rtd-ch-9f3a71c4d8e25b06";

    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    /**
     * @param { Document } dom 
     */
    async getChapterUrls(dom) {
        /** @type { NodeListOf<HTMLAnchorElement> } */
        const found = dom.querySelectorAll("div.divide-y a[href*='/chapters/']");

        return Array.from(found, anchor => {
            let titleNode = anchor.querySelector("div.flex-grow")
                || anchor.querySelector("span:first-of-type")
                || anchor;
            return {
                sourceUrl: anchor.href,
                title: titleNode.textContent.replace(/\s+/g, " ").trim()
            };
        });
    }

    /**
     * @param { Document } dom 
     */
    findContent(dom) {
        return dom.querySelector("article.chapter-text, article[aria-label='Chapter text']");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h2.font-bold");
    }

    static extractRscStream(dom) {
        let chunks = [];
        let regex = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
        for (let script of dom.querySelectorAll("script")) {
            let text = script.textContent || "";
            if (!text.includes("__next_f.push")) {
                continue;
            }
            let match;
            while ((match = regex.exec(text)) !== null) {
                try {
                    chunks.push(JSON.parse(`"${match[1]}"`));
                } catch {
                    // Ignore malformed chunk
                }
            }
        }
        return chunks.join("");
    }

    static resolveRscTextChunk(stream, refId) {
        let re = new RegExp(`(?:^|\\n)${refId}:T([0-9a-f]+),`);
        let match = stream.match(re);
        if (!match) {
            return null;
        }
        let len = parseInt(match[1], 16);
        let start = match.index + match[0].length;
        return stream.slice(start, start + len);
    }

    static async decodeChapterText(encodedContent, novelSlug, chapterNumber) {
        let binary = atob(encodedContent);
        let bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }

        let seedStr = `${ReadthedramaParser.CHAPTER_KEY}:${novelSlug}:${chapterNumber}`;
        let s = 0x811c9dc5;
        for (let i = 0; i < seedStr.length; i++) {
            s ^= seedStr.charCodeAt(i);
            s = Math.imul(s, 0x1000193);
        }
        s = (s >>> 0) || 0x9e3779b9;

        let out = new Uint8Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) {
            s ^= s << 13;
            s >>>= 0;
            s ^= s >>> 17;
            s ^= s << 5;
            s >>>= 0;
            out[i] = bytes[i] ^ (s & 255);
        }

        let format = "deflate-raw";
        if (out[0] === 0x1f && out[1] === 0x8b) {
            format = "gzip";
        } else if (out[0] === 0x78) {
            format = "deflate";
        }
        let stream = new Blob([out]).stream().pipeThrough(new DecompressionStream(format));
        return new Response(stream).text();
    }

    static appendParagraphsToDom(dom, text) {
        let article = dom.createElement("article");
        article.className = "chapter-text";
        let paragraphs = text
            .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]/g, " ")
            .split("\n\n")
            .filter(p => p.trim() !== "");
        for (let p of paragraphs) {
            let pNode = dom.createElement("p");
            pNode.textContent = p.trim();
            article.appendChild(pNode);
        }
        dom.body.appendChild(article);
    }

    async fetchChapter(url) {
        let dom = await super.fetchChapter(url);
        let contentNode = this.findContent(dom);

        if (!contentNode) {
            let stream = ReadthedramaParser.extractRscStream(dom);
            let encMatch = stream.match(
                /"encodedContent":"(?:\$([0-9a-f]+)|([^"]+))","novelSlug":"([^"]+)","chapterNumber":(\d+)/
            );
            if (encMatch) {
                let b64 = encMatch[2] || ReadthedramaParser.resolveRscTextChunk(stream, encMatch[1]);
                if (b64) {
                    let text = await ReadthedramaParser.decodeChapterText(b64, encMatch[3], encMatch[4]);
                    ReadthedramaParser.appendParagraphsToDom(dom, text);
                    return dom;
                }
            }

            // Fallback for older unencoded chapters
            for (let script of dom.querySelectorAll("script")) {
                let text = script.textContent.trim();
                if (text.startsWith("self.__next_f.push")) {
                    let match = text.match(/self\.__next_f\.push\((.+)\)/);
                    if (match) {
                        try {
                            let arr = JSON.parse(match[1]);
                            if (arr && arr.length > 1 && typeof arr[1] === "string") {
                                let str = arr[1];
                                if (!str.match(/^[0-9a-f]+:/) && (str.includes("\n\n") || str.length > 500)) {
                                    ReadthedramaParser.appendParagraphsToDom(dom, str);
                                    break;
                                }
                            }
                        } catch {
                            // ignore parsing errors and continue
                        }
                    }
                }
            }
        }
        return dom;
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1") || super.extractTitleImpl(dom);
    }

    /**
     * @param { Document } dom 
     */
    extractDescription(dom) {
        /** @type { HTMLMetaElement } */
        return dom.querySelector("meta[property='og:description']")?.content;
    }

    /**
     * @param { Document } dom 
     */
    extractSubject(dom) {
        /** @type { NodeListOf<HTMLDivElement> } */
        const tagContainers = dom.querySelectorAll("div.text-xs.border-none");

        return Array.from(tagContainers, container => container.textContent.trim()).join(", ");
    }

    /**
     * @param { Document } dom 
     */
    extractAuthor(dom) {
        /** @type { HTMLParagraphElement } */
        const found = dom.querySelector("p.mb-2");

        return (found && /\sby\s(.*)/.exec(found.textContent.trim())?.[1]?.trim())
            || super.extractAuthor(dom);
    }

    /**
     * @param { Document } dom 
     */
    findCoverImageUrl(dom) {
        /** @type { HTMLMetaElement } */
        return dom.querySelector("meta[property='og:image']")?.content;
    }
}