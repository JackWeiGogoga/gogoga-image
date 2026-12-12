# gogoga Image

**English** | [简体中文](https://github.com/JackWeiGogoga/gogoga-image/blob/main/README.zh-CN.md)

Handle images in your Obsidian notes the way Notion or Feishu Docs do: alignment, text wrapping, captions, images side by side, crop and annotate, and template names for pasted images. Click an image for a toolbar. **Images stay as standard Markdown image links**, and the layout adds just one comment line, so they still show without the plugin.

![Clicking an image shows its toolbar: wrap the text around it, then add a caption](https://raw.githubusercontent.com/JackWeiGogoga/gogoga-image/main/docs/readme/layout-en.gif)

**Website** [obsidian.gogoga.top](https://obsidian.gogoga.top/en/plugins/gogoga-image/) — try it live in your browser · Interface in English or Simplified Chinese, following Obsidian · Desktop and mobile · No image hosting

## Highlights

### Side by side with a drag

Drag an image next to another and they line up in a row, same height, full width; drag the gap to change the widths, or stack several rows into a grid.

![Dragging two images next to the first one to make a row, then dragging the gap between them](https://raw.githubusercontent.com/JackWeiGogoga/gogoga-image/main/docs/readme/row-en.gif)

### Annotate screenshots, keep the original

Boxes, arrows, text and mosaic to hide personal details before you share. Annotations are saved as a new image you can keep editing; crop, rotate and flip are on the toolbar too.

![Drawing a box, an arrow and text on an account screenshot, then blurring the email and phone number](https://raw.githubusercontent.com/JackWeiGogoga/gogoga-image/main/docs/readme/annotate-en.gif)

### Pasted screenshots get proper names

Named from a template like `{note}-{date}-{n}`, converted to a smaller WebP by default, with the link on its own line. Images in content pasted from the web can be downloaded into the vault as well.

![Pasting a screenshot saves it as "Weekly report-date-01.webp" on its own line](https://raw.githubusercontent.com/JackWeiGogoga/gogoga-image/main/docs/readme/paste-en.gif)

### An image library for the whole vault

A thumbnail grid you can filter and sort by folder or references; see which notes use each image, rename or move it with links updated, and clean up images nothing links to.

![The image library: a thumbnail grid, with the selected image's details and the notes that use it on the right](https://raw.githubusercontent.com/JackWeiGogoga/gogoga-image/main/docs/readme/library-en.png)

### Still plain Markdown

Image links stay as they are and widths use Obsidian's own `|300`; alignment, captions and rows are kept in one comment line below. Without the plugin or in another editor the images still show.

![Laid-out images on the left, and the same note's source on the right](https://raw.githubusercontent.com/JackWeiGogoga/gogoga-image/main/docs/readme/source-en.png)

### And more

- **Batch processing**: Convert, compress, shrink, grayscale, invert or rename every image in a note or folder
- **Uniform size and alignment**: Make a note's images the same width or height in one go
- **Perspective correction**: Straighten photos of slides and whiteboards
- **Invert in dark mode**: White screenshots stop glaring in a dark theme
- **Long notes stay fast**: Large images far off screen show a thumbnail first
- **Mobile**: Bigger toolbar and handles; the editor and annotator fill the screen

## Install

**Community plugins (recommended)**

Settings → Community plugins → turn off Restricted mode → Browse, search for **gogoga Image**, install and enable it.

<details>
<summary><b>Manual install</b></summary>

1. Open the [Releases page](https://github.com/JackWeiGogoga/gogoga-image/releases/latest) and download `main.js`, `manifest.json` and `styles.css` from **Assets** (not the Source code archive).
2. In your vault folder, go to `.obsidian/plugins/`, create a folder named `gogoga-image` and put the three files in it.
3. Restart Obsidian (or click refresh in Settings → Community plugins) and enable **gogoga Image**.

</details>

## Usage

Wherever a line holds exactly one image (`![[image.png]]` or `![](image.png)`), Live Preview and Reading view show it as an image block you can lay out.

Every feature is described in detail below; open a category to read it.

<details>
<summary><b>Layout: align, wrap, caption, width, rows, grids</b></summary>

- **Select**: click an image to select it; a toolbar appears above it (below it when the image is at the top of the editor). Esc deselects, ↑ / ↓ move to the line above / below. Typing or pressing Enter while an image is selected starts a new line after it.
- **Align**: left, center or right from the toolbar. Turn on **Center images by default** in the settings (or the gogoga theme's **Center images** option) and images you haven't aligned are centered.
- **Wrap text**: "Image on the left" / "Image on the right" in the toolbar. The text after the image flows around it, by default up to the next heading or horizontal rule; click the same button again to wrap only 1–5 paragraphs. Click an align button to stop wrapping. When the text beside the image is shorter than the image and the note ends there, click the empty space below the image in Live Preview to start a new line under it (the number of wrapped paragraphs is set to the current count).
- **Caption**: the caption button lets you type under the image; Enter to finish, Esc to cancel. Click an existing caption to edit it.
- **Width**: drag the handles on either side of a selected image. The width is written as Obsidian's own `|300`; centered images grow on both sides.
- **Side by side**: write several images next to each other on one line (`![[a.png]]![[b.png]]`), or drag an image to the left or right of another (onto the image or the empty space beside it) to put them in a row (up to 4; when a row is full the marker turns red and the drop is refused). Images in a row share one height and fill the line. Drag the gap between two images to change their widths, and double-click the gap (or click "Reset column widths" in the toolbar) to reset. Drag within a row to reorder; drag between two paragraphs to take an image out of the row and move it there.
- **Multi-row grids**: one image block can hold several rows, each filling the width and all the same width. Drag an image to the top or bottom edge of a row to give it a row of its own. In the right-click menu, **Arrange as grid: N per row** splits a block into rows, **Put in one row** joins them back, and **Join with images below** pulls in the next image block (when both fit in one row it puts them side by side, shown as **Put side by side with images below**). Inserting or pasting more than 4 images at once makes one grid (up to 40 per block).
- **Resize a whole group**: select an image in a row or grid and drag any of the four corners around the group to scale it evenly (each image grows at most to its original size). Drag back to full size, or use **Reset size** in the right-click menu, to fill the row again.
- **Reuse a group elsewhere**: right-click and choose **Copy link to the whole group** to copy `![[note#^id]]` (the block ID goes at the end of the group's last image line). Pasted into another note, the whole group shows with the same layout and caption.
- **Images outside the vault**: `![](file:///…)` images can be aligned, put in rows, captioned and opened in the viewer; tools that change the file (crop, annotate) are not offered.

</details>

<details>
<summary><b>Select, delete, undo, right-click menu, show source</b></summary>

- **Delete, copy**: Backspace / Delete removes the selected image (only that one in a row); ⌘C / ⌘X copy or cut it together with its layout, and pasting elsewhere keeps the layout. Backspace at the start of the line after an image, or Delete at the end of the line before it, first selects the image instead of joining it with the text.
- **Undo**: each layout change is one step; ⌘Z undoes it.
- **Right-click menu** (also under "More" in the toolbar): view, copy image, show source, copy Markdown, open in new tab, open in default app, show in folder, take out of row, delete. Double-click an image to view it large.
- **Show source**: "Show source" in the toolbar (or the right-click menu). The block turns into a text box showing the image line and the comment line below it, editable in place; Esc or clicking elsewhere closes it and writes changes back (⌘Z undoes them).

</details>

<details>
<summary><b>Editing images: crop, rotate, annotate, small tools</b></summary>

- **Crop, rotate, flip**: "Edit image" in the toolbar (or the right-click menu). Crop freely or lock to the original ratio, 1:1, 4:3, 3:4 or 16:9; rotate 90° left or right, flip horizontally or vertically; ⌘Z / ⌘⇧Z (or the buttons) undo and redo step by step, and Reset starts over. To just turn an image, right-click it and choose "Rotate left 90°" or "Rotate right 90°", no editor needed. Saving overwrites the image; press ⌘Z in the note to switch back to the original and ⌘⇧Z to redo (only the latest edit of an image), or click Undo in the notice, or later right-click the image and choose "Restore version before editing" (again to switch back). The version before editing is kept in the plugin cache, one per image, removed after 30 days, when the total passes 200 MB, or when the image is deleted; the original also goes to the trash per Obsidian's setting as a long-term fallback. PNG, JPG and WebP.
- **Annotate**: "Annotate" in the toolbar. Rectangle, arrow, pen, text and mosaic, seven preset colors plus a custom one (a 60-color palette, recent colors and the system color picker) and three widths; the select tool moves or deletes an annotation (double-click text to edit it), ⌘Z / ⌘⇧Z undo and redo, and V R A P T M switch tools. Zoom with ⌘/Ctrl + scroll, a pinch, ⌘+ / ⌘- / ⌘0 or the toolbar buttons; when zoomed in, scroll or hold Space and drag to move around. It saves a new image (`name-annotated.png`, next to the original) and the link in your note points to it, keeping width, alignment and caption; the original is untouched. Click Annotate on that new image later and every annotation is still editable; saving overwrites the new image, and like a crop, ⌘Z in the note or "Restore version before editing" brings the previous version back (it also goes to the trash).
- **Small tools in the right-click menu**: "Resize original" (shrink only, ⌘Z in the note switches back), "Straighten perspective" (for slides and whiteboards photographed at an angle), "Copy as Base64", "Invert colors (black background to white)" and "Grayscale" (they edit the original and keep a backup you can restore), "Invert colors in dark theme" (white-background screenshots stop glaring; display only). ⌘/Ctrl + scroll wheel over a single image changes its width.

</details>

<details>
<summary><b>Pasting and saving: names, web images, formats</b></summary>

- **Paste and drop images**: pasted screenshots and images dragged in from Finder / Explorer get a name from a template, `{note}-{date}-{seq}` by default (e.g. `beach-20261204-01.png`), go to Obsidian's attachment location (or a save location you set, e.g. `./assets/{note}`), and the link gets its own line so it can be laid out. When a note is renamed or moved to another folder, the attachments named for it follow: they are renamed and moved along (only those used by that note alone whose name or folder matches the template; names you chose yourself and images used elsewhere stay put). You can set a display width for pasted images; several images pasted at once go side by side by default. Images pasted right after an image, or with the cursor at the end of an image block or on the empty line right below it, join that block too (a new row after 4; leave an empty line to paste one on its own).
- **Download web images**: when you paste content with images from a web page or Word, the web images are downloaded to the attachment location, named with the template and linked locally (alt text and width kept). Failed ones keep their links and are listed in a notice. For existing notes, use the command "Download web images in this note", or **Download web images** in the note's menu (file list, tab, or **More options** at the top right). Right-click a downloaded image and choose "Restore web image" to switch back to the original URL (works even after the local file is deleted; ⌘Z undoes it).
- **Convert and shrink when saving**: pasted PNG and BMP screenshots can become WebP, JPEG or PNG (WebP at quality 92 by default, barely distinguishable); if the result is larger, the original is kept. HEIC (iPhone photos) and TIFF are always converted to a format that displays; JPG and WebP can optionally be recompressed; images larger than a set size (long side, width or height) are scaled down.

</details>

<details>
<summary><b>Managing: batch, uniform size, library, cleanup, insert</b></summary>

- **Batch process**: the command "Batch process images" (or the button in settings or the image library, or **Batch process images in this note** in a note's menu) converts, recompresses, shrinks, turns to grayscale or inverts colors, or renames (with the file name template; names that already fit are kept) the images in the current note, a folder, the whole vault or the ones selected in the library. When an extension or name changes, links in notes and canvases follow and the original goes to the trash; annotated images, GIF and SVG are left alone.
- **Uniform size and alignment**: the command "Make image sizes and alignment uniform" (or **Make image sizes and alignment uniform in this note** in a note's menu; with text selected, **Make selected images uniform in size and alignment** in the editor's right-click menu changes only those lines). Same width, same height (the width is worked out from each image's proportions and written as `|width`, so nothing is stretched) and/or the same alignment; the window shows how many images will change. Side-by-side rows and grids only get the alignment; wrapped images and images in lists keep theirs. One Cmd/Ctrl+Z undoes it.
- **Image library**: the command "Open image library" (or the ribbon icon). Every image in the vault on one page: a thumbnail grid that stays smooth in large vaults, search by name, filter by folder, sort and group by time, size, name or usage; pick "This note" in the folder dropdown (or run "Show images in this note") to see only the images the current note uses, in order; the side panel lists the notes that use an image and jumps to them; rename one or many, move to a folder (links follow), move to the trash, batch process, insert into a note. Pick "Other attachments" in the top dropdown to manage PDFs, audio and video, Office files and archives the same way: find unused ones, rename, move, trash; double-click to open.
- **Clean up unused images**: the command "Clean up unused images" opens the image library filtered to unused images; pick the ones to move to the trash (per Obsidian's deletion setting). To avoid mistakes, an image whose file name appears anywhere in a note's text (HTML, other plugins' formats) and the original of an annotated image count as used.
- **Insert from the library**: the command "Insert image from library". Pick images from thumbnails, choose alignment, wrap and caption first, then insert; several images become a row in the order you picked them (more than 4 become a multi-row grid).

</details>

<details>
<summary><b>Thumbnails and mobile</b></summary>

- **Large image thumbnails**: in Live Preview, large images far from the screen show a thumbnail first and switch to the original as you scroll near, so long notes stay smooth. Thumbnails live in the plugin's own `cache` folder, never in your notes or attachments; stale ones are removed at the next start.
- **On phones**: tap an image to select it. Toolbar buttons and handles are larger; drag a handle to resize and drag a gap to change column widths. Swiping over an image scrolls the page and never moves the image. The edit and annotate windows fill the screen so you can crop and draw with a finger.

</details>

<details>
<summary><b>What is written to your file</b></summary>

```markdown
![[beach.png|300]]
<!-- gogoga-image: {"a":"center","cap":"Figure 1 Beach"} -->

![[one.png]]
![[two.png]]
![[three.png]]
<!-- gogoga-image: {"row":3,"cols":[2,1,1]} -->

![[one.png]]
![[two.png]]
![[three.png]]
![[four.png]]
![[five.png]]
<!-- gogoga-image: {"row":5,"rows":[2,3]} -->
```

- Image links are unchanged; width uses Obsidian's own `|300`.
- The comment line right below the images holds the layout: `a` alignment, `wrap` text wrap (`left` / `right`), `n` paragraphs to wrap, `row` images in the block, `rows` images per row in a multi-row grid (like `[2,3]`), `cols` width ratios, `cap` caption. Images with the default layout (left-aligned, no caption) get no comment.
- Without the plugin: Reading view hides the comment and shows the images one by one; Live Preview shows the comment line as text (Obsidian hides HTML comments only in Reading view).

</details>

<details>
<summary><b>Settings</b></summary>

- **Lay out images in Live Preview** and **Show layout in Reading view and PDF export** can be turned off separately to get Obsidian's default display back.
- **Use alt text as caption**: text written as `![[image.png|This is a caption]]` shows as a caption (off by default).
- **Italic captions**: show caption text in italics (off by default).
- **Name pasted and dropped images with a template** and **File name template**: use `{note}` `{date}` `{time}` `{name}` `{seq}` `{random}` `{md5:8}`. With `{seq}` the first unused number from 01 is taken; without it, -2 is added to a duplicate. `{random}` is 6 random lowercase letters and digits (`{random:8}` for another length). `{date:YYYYMMDDHHmmss}` sets your own date and time format, moment style (`YYYY` `MM` `DD` `HH` `mm` `ss` `SSS`, `[text]` as is); `{YYYYMMDDHHmmssSS}` copied from other plugins works too. `{prompt}` asks you for some text when you paste or drop (once per paste) and puts it in the file name; leave it empty to drop that part, e.g. `{YYYY-MM-DD HH_mm }{prompt}`. Turn it off to let Obsidian handle pastes as usual.
- **Display width of pasted images** (not set by default), **Put several pasted images side by side** (on by default), **Save location** (use `{note}` `{notefolder}` `{date}` `{year}` `{month}` `{day}`, `{date:YYYY-MM}`, start with `./` for a folder relative to the note; empty follows Obsidian's attachment location), **Download web images when pasting** (on by default), **Convert format when saving** (don't convert / JPEG / WebP / PNG, WebP by default), **Quality** (10–100, 92 by default), **Recompress JPG and WebP too** (off by default), **Shrink large images** (off by default), **Show how much was saved** (on by default; it also says why an image was not converted when a format is set); the Batch process button handles existing images.
- **Show thumbnails for large images first** (on by default), with a button to clear the cache; **Versions before editing**: shows how many are kept and their size, with a button to clear them; **Clean up unused images**: Find opens the unused list in the image library; **Image library**: Open.
- **Detect conflicting image plugins**: at startup, if other plugins also handle pasted images or image display, a notice lists them, with a button to open Community plugins and turn them off, or Don't show again. gogoga Image never turns other plugins off for you.

</details>

## Community

Bugs and feature requests: please open an [issue](https://github.com/JackWeiGogoga/gogoga-image/issues) with a screenshot or recording and the version. Usage questions are welcome in [GitHub Discussions](https://github.com/JackWeiGogoga/gogoga-site/discussions/categories/q-a). Chinese-speaking users can also join the WeChat group: add `JackWeiGogoga` with the note “gogoga”, or scan the QR code on the [community page](https://obsidian.gogoga.top/en/community/).

## Support

gogoga is free and open source. If this plugin helps you, you can support its development on [afdian (爱发电)](https://afdian.com/a/jackweigogoga). Obsidian also shows a support button for it in the community directory. Bug reports and ideas help just as much.

## License

[MIT](LICENSE)
