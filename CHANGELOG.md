# Changelog

All notable changes to gogoga Image are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). 中文版见 [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md).

## [Unreleased]

## [0.1.0] - 2026-12-04

### Added
- First version. A line holding exactly one image becomes an image block you can lay out, in Live Preview and Reading view. Image links stay unchanged; the layout is kept in one comment line right below them.
- Click an image to select it and get a toolbar: align left, center or right; wrap text (image on the left or right, up to the next heading by default, or only 1–5 paragraphs); caption. When the image is at the top of the editor, the toolbar goes below it.
- Drag the handles on either side of an image to resize it; the width is written as Obsidian's own `|300`.
- Drag an image next to another to put them in a row (up to 4) with one shared height filling the line. Drag the gap to change widths, double-click it to reset; drag within a row to reorder, or between two paragraphs to take an image out.
- Backspace / Delete remove the selected image, ⌘C / ⌘X copy or cut it with its layout. Backspace / Delete on the line right after / before an image select it first instead of joining it with text. Every change is one ⌘Z step.
- Show source (toolbar or right-click menu): the image block turns into a text box with the image line and its comment line, editable in place; Esc or clicking elsewhere closes it and writes changes back (⌘Z undoes them).
- Right-click menu: view, copy image, copy Markdown, open in new tab, open in default app, show in folder, take out of row, delete. Double-click to view large.
- On phones: tap to select, larger buttons and handles, drag handles and gaps with a finger; swiping over an image scrolls the page.
- Settings: turn layout on or off for Live Preview and Reading view separately; optionally show the alt text in `![[image.png|text]]` as a caption.
- Crop, rotate and flip ("Edit image" in the toolbar or right-click menu): free crop or lock to the original ratio, 1:1, 4:3, 3:4 or 16:9; rotate 90° left or right; flip horizontally or vertically. Saving overwrites the image and the original goes to the trash per Obsidian's setting. PNG, JPG and WebP.
- Annotate ("Annotate" in the toolbar): rectangle, arrow, pen, text and mosaic, seven preset colors plus custom colors (palette, recent colors, system picker), three widths, move, delete, undo and redo. It saves a new image and the note's link points to it (width and layout kept, one ⌘Z undoes it); the original is untouched, and opening Annotate on the new image later keeps every annotation editable.
- Pasted and dropped images get a name from a template, `{note}-{date}-{seq}` by default, are saved to Obsidian's attachment location, and the link gets its own line; templates can also use `{time}` `{name}` `{md5:8}`. Can be turned off in settings.
- At startup, image plugins that conflict (they also handle pasted images or image display) are listed with a suggestion to turn them off and a button to open Community plugins; nothing is turned off for you.
- On phones the edit and annotate windows fill the screen and cropping and drawing work with a finger.
- Re-annotating an existing annotated image can be undone too: ⌘Z in the note or "Restore version before editing", and the previous version goes to the trash. "Restore version before editing" itself can be undone with ⌘Z.
- Edits can be undone: ⌘Z / ⌘⇧Z step through the edit window's history; after saving, ⌘Z in the note switches back to the original and ⌘⇧Z redoes it (the latest edit of each image), Undo in the notice does the same, and later the right-click menu offers "Restore version before editing". That version is kept in the plugin cache, one per image, removed after 30 days, past 200 MB in total, or when the image is deleted; the original still goes to the trash.
- When you paste content from a web page or Word, its web images are downloaded to the attachment location, named with the template and linked locally; failed ones keep their links and are listed. For existing notes, use the command "Download web images in this note". Right-click a downloaded image and choose "Restore web image" to switch back to the original URL, even after the local file is deleted.
- Compress when pasting: PNG screenshots can be converted to JPEG or WebP at three quality levels, WebP at high quality by default; if the result is larger, the PNG is kept.
- Clean up unused images: review a list (thumbnail, path, size) first, then move the ones you tick to the trash per Obsidian's deletion setting. Images used in canvases, mentioned by file name in a note's text, or kept as the original of an annotated image are never listed.
- Large image thumbnails: in Live Preview, large images far from the screen show a thumbnail and switch to the original as you scroll near; thumbnails live in the plugin's own cache folder, never in your notes or attachments.

[Unreleased]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.1.0...HEAD
[0.1.0]: https://github.com/JackWeiGogoga/gogoga-image/releases/tag/0.1.0
