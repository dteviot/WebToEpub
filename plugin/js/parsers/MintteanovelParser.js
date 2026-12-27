// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("mintteanovel.com", () => new MintteanovelParser());

class MintteanovelParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1500;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let chapters = await this.getChapterUrlsFromMultipleTocPages(
            dom,
            MintteanovelParser.extractPartialChapterList,
            MintteanovelParser.getUrlsOfTocPages,
            chapterUrlsUI
        );
        return chapters.reverse();
    }

    static extractPartialChapterList(dom) {
        let items = [...dom.querySelectorAll(".chapter-list .chapter-item")];
        let chapters = [];
        for (let item of items) {
            let link = item.querySelector("a[href]");
            if (!link) {
                continue;
            }
            let titleEl = item.querySelector("h3.uk-link-heading") || link;
            let title = titleEl.textContent.replace(/\s+/g, " ").trim();
            let isLocked = item.classList.contains("is-locked")
                || item.classList.contains("locked")
                || item.querySelector("[uk-icon*='lock'], .lock-icon, .chapter-locked") !== null;
            chapters.push({
                sourceUrl: link.href,
                title,
                isIncludeable: !isLocked
            });
        }
        return chapters;
    }

    static getUrlsOfTocPages(dom) {
        let links = [...dom.querySelectorAll("ul.uk-pagination a[href*='/page/']")];
        let maxPage = 1;
        let sampleUrl = null;
        for (let a of links) {
            let match = a.href.match(/\/page\/(\d+)\//);
            if (match) {
                let pageNum = parseInt(match[1], 10);
                if (pageNum > maxPage) {
                    maxPage = pageNum;
                }
                if (!sampleUrl) {
                    sampleUrl = a.href;
                }
            }
        }
        if (maxPage <= 1 || !sampleUrl) {
            return [];
        }
        let baseUrl = sampleUrl.split("#")[0];
        let urls = [];
        for (let p = 2; p <= maxPage; p++) {
            urls.push(baseUrl.replace(/\/page\/\d+\//, `/page/${p}/`));
        }
        return urls;
    }

    static hexToBytes(hex) {
        if (typeof hex !== "string" || hex.length % 2 !== 0) {
            return null;
        }
        let bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        }
        return bytes;
    }

    static base64ToBytes(b64) {
        let binary = atob(String(b64 || "").replace(/\s+/g, ""));
        let bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    static async decryptStandardChapter(payload, decryptionKeyB64) {
        let passBytes = MintteanovelParser.base64ToBytes(decryptionKeyB64);
        let saltBytes = MintteanovelParser.hexToBytes(payload.salt);
        let ivBytes = MintteanovelParser.hexToBytes(payload.iv);
        let cipherBytes = MintteanovelParser.base64ToBytes(payload.ciphertext);
        if (!saltBytes || !ivBytes || !cipherBytes) {
            throw new Error("Invalid encrypted chapter payload.");
        }
        let keyMaterial = await crypto.subtle.importKey(
            "raw",
            passBytes,
            "PBKDF2",
            false,
            ["deriveKey"]
        );
        let aesKey = await crypto.subtle.deriveKey(
            {
                name: "PBKDF2",
                salt: saltBytes,
                iterations: 999,
                hash: "SHA-512"
            },
            keyMaterial,
            { name: "AES-CBC", length: 256 },
            false,
            ["decrypt"]
        );
        let plainBuffer = await crypto.subtle.decrypt(
            { name: "AES-CBC", iv: ivBytes },
            aesKey,
            cipherBytes
        );
        return new TextDecoder("utf-8").decode(plainBuffer);
    }

    static extractInlineEncryptedPayload(dom) {
        let encrypted = null;
        let decryptionKey = null;
        for (let script of dom.querySelectorAll("script")) {
            let text = script.textContent || "";
            if (!encrypted && text.includes("InitMangaEncryptedChapter")) {
                let m = text.match(/InitMangaEncryptedChapter\s*=\s*(\{[\s\S]*?\}|"(?:[^"\\]|\\.)*")\s*;/);
                if (m) {
                    try {
                        let parsed = JSON.parse(m[1]);
                        encrypted = typeof parsed === "string" ? JSON.parse(parsed) : parsed;
                    } catch {
                        // Ignore malformed JSON
                    }
                }
            }
            if (!decryptionKey && text.includes("decryption_key")) {
                let m = text.match(/"decryption_key"\s*:\s*"([^"]+)"/);
                if (m) {
                    decryptionKey = m[1];
                }
            }
        }
        return { encrypted, decryptionKey };
    }

    async fetchChapter(url) {
        let dom = await super.fetchChapter(url);
        let contentEl = this.findContent(dom);
        if (!contentEl) {
            return dom;
        }
        if (contentEl.querySelector(".lock-card")) {
            throw new Error(`Chapter is locked and requires logging in on mintteanovel.com (${url}).`);
        }

        let { encrypted, decryptionKey } = MintteanovelParser.extractInlineEncryptedPayload(dom);
        if (encrypted && encrypted.ciphertext && encrypted.iv) {
            if (encrypted.mode === "gated") {
                throw new Error(`Chapter uses gated decryption which is not currently supported (${url}).`);
            }
            if (!decryptionKey) {
                throw new Error(`Encrypted chapter is missing decryption_key (${url}).`);
            }
            let html = await MintteanovelParser.decryptStandardChapter(encrypted, decryptionKey);
            let sanitized = util.sanitize(html);
            while (contentEl.firstChild) {
                contentEl.removeChild(contentEl.firstChild);
            }
            util.moveChildElements(sanitized.body, contentEl);
        }
        return dom;
    }

    findContent(dom) {
        return dom.querySelector("#chapter-content");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.uk-h2, h1");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, ".lock-card, .im-chapter-pager, .like-share-section");
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        return dom.querySelector("#manga-title, h1");
    }

    extractAuthor(dom) {
        let author = dom.querySelector(".manga-info-details a[href*='/tac-gia/']");
        return author?.textContent?.trim() || super.extractAuthor(dom);
    }

    extractLanguage() {
        return "vi";
    }

    extractSubject(dom) {
        let genres = [...dom.querySelectorAll("a[href*='/the-loai/']")]
            .map(a => a.textContent.replace(/\s+/g, " ").trim())
            .filter(Boolean);
        return [...new Set(genres)].join(", ");
    }

    extractDescription(dom) {
        let desc = dom.querySelector("#manga-description");
        return desc ? desc.textContent.trim() : super.extractDescription(dom);
    }

    findCoverImageUrl(dom) {
        let shareBtn = dom.querySelector("[data-im-share-card]");
        if (shareBtn) {
            try {
                let data = JSON.parse(shareBtn.getAttribute("data-im-share-card"));
                if (data?.cover_raw) {
                    return data.cover_raw;
                }
            } catch {
                // Fall back to img tag
            }
        }
        return util.getFirstImgSrc(dom, "img.image-3-4")
            || dom.querySelector("img.image-3-4")?.src
            || null;
    }
}
