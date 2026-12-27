// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("inner-child-reads.com", () => new InnerChildReadsParser());

class InnerChildReadsParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.fontMaps = new Map();
    }

    async getChapterUrls(dom) {
        let links = [...dom.querySelectorAll(".np-chapter-list a")];
        if (links.length === 0) {
            let content = dom.querySelector(".post-content, .entry-content");
            return content ? util.hyperlinksToChapterList(content) : [];
        }
        let chapters = links.map((a, index) => {
            let titleEl = a.querySelector(".np-chtitle");
            let title = (titleEl ? titleEl.textContent : a.textContent).trim();
            let isLocked = Boolean(a.querySelector(".np-lock"));
            return {
                sourceUrl: a.href,
                title: title,
                isIncludeable: !isLocked,
                _index: index,
                _sortKey: this.extractChapterSortKey(title, a.href)
            };
        });

        let hasNumbered = chapters.some(ch => ch._sortKey !== null);
        if (hasNumbered) {
            chapters.sort((a, b) => {
                if (a._sortKey === null && b._sortKey === null) {
                    return a._index - b._index;
                }
                if (a._sortKey === null) {
                    return 1;
                }
                if (b._sortKey === null) {
                    return -1;
                }
                if (a._sortKey.group !== b._sortKey.group) {
                    return a._sortKey.group - b._sortKey.group;
                }
                if (a._sortKey.major !== b._sortKey.major) {
                    return a._sortKey.major - b._sortKey.major;
                }
                if (a._sortKey.minor !== b._sortKey.minor) {
                    return a._sortKey.minor - b._sortKey.minor;
                }
                return a._index - b._index;
            });
        }

        return chapters.map(({ sourceUrl, title, isIncludeable }) => ({
            sourceUrl,
            title,
            isIncludeable
        }));
    }

    extractChapterSortKey(title, url) {
        if (/^\s*prologue\b/i.test(title)) {
            return { group: 0, major: 0, minor: 0 };
        }
        let extraMatch = title.match(/\b(?:extra|epilogue|side\s*story)\s*(\d+)?(?:\.(\d+))?/i);
        if (extraMatch) {
            return {
                group: 2,
                major: extraMatch[1] ? parseInt(extraMatch[1], 10) : 0,
                minor: extraMatch[2] ? parseInt(extraMatch[2], 10) : 0
            };
        }
        let titleMatch = title.match(/\b(?:chapter|ch\.?)\s*(\d+)(?:\.(\d+))?/i);
        if (titleMatch) {
            return {
                group: 1,
                major: parseInt(titleMatch[1], 10),
                minor: titleMatch[2] ? parseInt(titleMatch[2], 10) : 0
            };
        }
        let urlMatch = (url || "").match(/chapter-(\d+)(?:-(\d+))?/i);
        if (urlMatch) {
            return {
                group: 1,
                major: parseInt(urlMatch[1], 10),
                minor: urlMatch[2] ? parseInt(urlMatch[2], 10) : 0
            };
        }
        return null;
    }

    async fetchChapter(url) {
        let dom = (await HttpClient.wrapFetch(url)).responseXML;
        let fontUrl = this.extractStpFontUrl(dom);
        if (fontUrl) {
            let charMap = await this.getStpCharMap(fontUrl);
            let target = dom.querySelector(".stp-protected") || this.findContent(dom);
            if (target && charMap.size > 0) {
                this.decipherElementText(target, charMap);
            }
        }
        return dom;
    }

    extractStpFontUrl(dom) {
        let styles = [...dom.querySelectorAll("style")];
        for (let style of styles) {
            let text = style.textContent || "";
            let match = text.match(/font-family\s*:\s*['"]?STPFont['"]?[^}]*src\s*:\s*url\(['"]?([^'")]+)['"]?\)/i);
            if (match) {
                return match[1];
            }
        }
        return null;
    }

    async getStpCharMap(fontUrl) {
        if (this.fontMaps.has(fontUrl)) {
            return this.fontMaps.get(fontUrl);
        }
        let xhr = await HttpClient.wrapFetch(fontUrl);
        let charMap = await this.parseWoffCmapToCharMap(new Uint8Array(xhr.arrayBuffer));
        this.fontMaps.set(fontUrl, charMap);
        return charMap;
    }

    async parseWoffCmapToCharMap(bytes) {
        let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
        if (sig !== "wOFF") {
            return new Map();
        }
        let numTables = view.getUint16(12, false);
        let cmapBytes = null;
        for (let i = 0; i < numTables; i++) {
            let off = 44 + i * 20;
            let tag = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
            if (tag === "cmap") {
                let tableOffset = view.getUint32(off + 4, false);
                let compLen = view.getUint32(off + 8, false);
                let origLen = view.getUint32(off + 12, false);
                let raw = bytes.subarray(tableOffset, tableOffset + compLen);
                if (compLen !== origLen) {
                    let stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate"));
                    cmapBytes = new Uint8Array(await new Response(stream).arrayBuffer());
                } else {
                    cmapBytes = raw;
                }
                break;
            }
        }
        if (!cmapBytes) {
            return new Map();
        }

        let cv = new DataView(cmapBytes.buffer, cmapBytes.byteOffset, cmapBytes.byteLength);
        let numSubtables = cv.getUint16(2, false);
        let subOff = -1;
        for (let i = 0; i < numSubtables; i++) {
            let recOff = 4 + i * 8;
            let offset = cv.getUint32(recOff + 4, false);
            if (cv.getUint16(offset, false) === 4) {
                subOff = offset;
                break;
            }
        }
        if (subOff < 0) {
            return new Map();
        }

        let segCount = cv.getUint16(subOff + 6, false) / 2;
        let endCodeOff = subOff + 14;
        let startCodeOff = endCodeOff + segCount * 2 + 2;
        let idDeltaOff = startCodeOff + segCount * 2;
        let idRangeOff = idDeltaOff + segCount * 2;

        let charMap = new Map();
        for (let s = 0; s < segCount; s++) {
            let endCode = cv.getUint16(endCodeOff + s * 2, false);
            if (endCode === 0xFFFF) {
                continue;
            }
            let startCode = cv.getUint16(startCodeOff + s * 2, false);
            let idDelta = cv.getInt16(idDeltaOff + s * 2, false);
            let rangeOffset = cv.getUint16(idRangeOff + s * 2, false);

            for (let cp = startCode; cp <= endCode; cp++) {
                let gid;
                if (rangeOffset === 0) {
                    gid = (cp + idDelta) & 0xFFFF;
                } else {
                    let gidPos = idRangeOff + s * 2 + rangeOffset + (cp - startCode) * 2;
                    gid = cv.getUint16(gidPos, false);
                    if (gid !== 0) {
                        gid = (gid + idDelta) & 0xFFFF;
                    }
                }
                let decoded = this.openSansGidToChar(gid);
                if (decoded !== null) {
                    charMap.set(cp, decoded);
                }
            }
        }
        return charMap;
    }

    openSansGidToChar(gid) {
        if (gid >= 3 && gid <= 97) {
            return String.fromCharCode(gid + 29);
        }
        if (gid >= 98 && gid <= 193) {
            return String.fromCharCode(gid + 62);
        }
        const punctuation = {
            513: "\u2013",
            514: "\u2014",
            517: "\u2018",
            518: "\u2019",
            521: "\u201C",
            522: "\u201D",
            526: "\u2022",
            527: "\u2026"
        };
        return punctuation[gid] || null;
    }

    decipherElementText(root, charMap) {
        let walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        let node;
        while ((node = walker.nextNode()) !== null) {
            let text = node.nodeValue;
            if (!text) {
                continue;
            }
            let out = "";
            let changed = false;
            for (let i = 0; i < text.length; i++) {
                let cp = text.charCodeAt(i);
                if (cp >= 0xE000 && cp <= 0xF8FF && charMap.has(cp)) {
                    out += charMap.get(cp);
                    changed = true;
                } else {
                    out += text[i];
                }
            }
            if (changed) {
                node.nodeValue = out;
            }
        }
    }

    findContent(dom) {
        return dom.querySelector(".stp-protected")
            || dom.querySelector(".post-content")
            || dom.querySelector(".entry-content");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.page-title, h1.post-title, h1.entry-title");
    }

    extractAuthor(dom) {
        let metaItems = [...dom.querySelectorAll(".np-meta span, .np-meta div, .np-meta p")];
        for (let item of metaItems) {
            let text = item.textContent.trim();
            let match = text.match(/^(?:Author|By)\s*:\s*(.+)$/i);
            if (match) {
                return match[1].trim();
            }
        }
        return super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let tags = [...dom.querySelectorAll(".np-genres a")];
        return tags.map(t => t.textContent.trim()).filter(Boolean).join(", ");
    }

    extractDescription(dom) {
        let desc = dom.querySelector(".np-synopsis, .np-desc");
        return desc ? desc.textContent.trim() : "";
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.post-title, h1.entry-title, h1.page-title");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".np-cover")
            || dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || null;
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            "style, script, .chapter-navigation, .stp-skip, .sharedaddy, .jp-relatedposts, .code-block, .post-navigation, .nav-links"
        );
        super.removeUnwantedElementsFromContentElement(element);
    }
}
