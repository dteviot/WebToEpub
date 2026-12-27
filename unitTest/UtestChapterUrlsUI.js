
"use strict";

module("UChapterUrlsUI");

QUnit.test("chaptersToHTML", function (assert) {
    let parser = {
        chapters: [
            { isIncludeable: true,  sourceUrl: "http://a.com", title: "1" },
            { isIncludeable: false, sourceUrl: "http://b.com", title: "2" },
            { isIncludeable: true,  sourceUrl: "http://c.com", title: "3" }
        ]
    };

    let ui = new ChapterUrlsUI(parser);
    let out = ui.chaptersToHTML(parser.chapters);
    assert.equal(out, "<a href=\"http://a.com\">1</a>\r<a href=\"http://c.com\">3</a>\r");
});

QUnit.test("chaptersToHTML", function (assert) {
    let innerHtml = "<a href=\"http://a.com\">1</a>\r<a href=\"http://c.com\">3</a>\r";
    let ui = new ChapterUrlsUI(null);
    let chapters = ui.htmlToChapters(innerHtml);
    assert.equal(chapters.length, 2);
    assert.equal(chapters[0].sourceUrl, "http://a.com/");
    assert.equal(chapters[1].title, "3");
});

QUnit.test("Shift selection skips filtered chapters in both directions", function (assert) {
    let table = document.createElement("table");
    table.id = "chapterUrlsTable";
    document.getElementById("qunit-fixture").appendChild(table);
    let chapters = [{}, { isIncludeable: false }, {}, {}];
    for (let chapter of chapters) {
        ChapterUrlsUI.appendCheckBoxToRow(table.insertRow(), chapter);
    }
    table.rows[1].hidden = true;

    // The clicked endpoint already has the requested state.
    ChapterUrlsUI.setRowCheckboxState(table.rows[3], false);
    ChapterUrlsUI.updateRange(0, 3, false);
    assert.deepEqual(chapters.map(c => c.isIncludeable), [false, false, false, false]);

    ChapterUrlsUI.setRowCheckboxState(table.rows[0], true);
    ChapterUrlsUI.updateRange(3, 0, true);
    assert.deepEqual(chapters.map(c => c.isIncludeable), [true, false, true, true]);
    assert.notOk(table.rows[1].querySelector("input").checked);
});
