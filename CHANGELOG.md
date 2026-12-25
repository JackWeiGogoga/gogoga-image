# Changelog

All notable changes to gogoga Image are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). 中文版见 [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md).

## [Unreleased]

## [0.35.0] - 2026-12-25

### Added
- Upload and paste images directly in the image library (#23): click "Upload images" in the library toolbar to pick one or more local images, or paste images directly into the library to save them into your vault without inserting them into a note. Saved images follow your current file name template (empty `{note}` placeholders and extra separators are removed automatically; if the template uses `{prompt}`, you are asked once) as well as your format conversion, compression, and resize settings. When a specific folder is selected in the library filter, images are saved to that folder first; otherwise they follow your save location template or Obsidian's attachment folder setting. Newly added images appear and are selected right away (including under the "Unused" filter), and pasting images while viewing "Other attachments" switches back to "Images" automatically. Uploading and pasting in the library still work even when "Name pasted and dropped images with a template" is turned off, and pasting is left alone while typing in the search box or viewing an image full screen.

### Fixed
- Fixed an issue on Obsidian 1.16+ where, when Excalidraw loaded or was re-enabled after gogoga Image, Excalidraw's "Annotate image" and "Crop image" commands were unavailable for a selected image in Live Preview, and the layout comment remained in the note after running them in Source mode.

## [0.34.1] - 2026-12-24

### Fixed
- Fixed an issue where image viewer buttons could be covered by Obsidian 1.16+ UI (#22): native top and bottom bars now hide automatically on mobile when native interface is enabled, close and rotate buttons clear the titlebar and window controls on Windows and Linux, and zoom/double-click positioning stays aligned when offset below the titlebar.

## [0.34.0] - 2026-12-22

### Added
- In the image library, select one or more unused images or other attachments and choose “Ignore during cleanup” in the details pane or right-click menu. The “Unused” filter skips these files, so neither Select All nor the cleanup button at the top will include them. The banner shows how many files were skipped. Choose “Ignored” in the filter menu to review them and use “Stop ignoring” to include them in cleanup again. The ignore list updates automatically when you rename, move, or delete files.

## [0.33.2] - 2026-12-21

### Fixed
- In Live Preview, you can now click to place the cursor in text below a wrapped image and drag to select it across lines.

## [0.33.1] - 2026-12-19

### Improved
- Text annotations now have a larger maximum font size. On small images, the largest of the three sizes is about 43% larger, going from 28 px to 40 px.

## [0.33.0] - 2026-12-18

### Added
- Caption template (#17): fill in **Caption template** in settings and pasted or dropped images get a caption automatically, e.g. `{date:YYYY-MM-DD HH:mm} {prompt}`. It takes the same variables as the file name template, and colons and slashes stay as they are. `{seq}` is the number in the file name, or the image's position in this paste if the file name has no `{seq}`. With `{prompt}` in both templates you're asked once. Images side by side each get their own caption; images right after a list marker (`- `) and images in tables get none. With **Use alt text as caption** on, a single image's caption goes into its alt text. Empty by default: no caption.

### Improved
- The image library remembers your last choices (#19): images / other attachments, folder, sort and grouping are restored when you open it again, also after restarting Obsidian. "Clean up unused images" still shows unused files, now within the remembered type and folder. The search text, the "This note" scope and All / Unused / Used aren't remembered; if the remembered folder no longer exists, it goes back to all folders.
- Resizing an original below the width set in its link now removes that width, so the image shows at its new size instead of being blown up and blurry (#18).

### Fixed
- When an image occasionally can't be read or encoded during format conversion, pasted and dropped images were not saved at all, and images from "Insert attachment" silently stayed in their original format. Now the original is always saved, with a notice that it couldn't be converted and the original was kept. The notice shows even when "Show how much was saved" is turned off.
- Images you paste, drop or insert from the image library inside a quote or callout no longer fall out of it: every new line gets the same `> ` prefix as the current line, including in nested quotes and in lists inside quotes. On an empty `> ` line the image goes on that line; on a callout's title line the title stays whole and the image goes on the next line.
- Pasting an image into a code block inside a quote or a list no longer splits the code block.

## [0.32.0] - 2026-12-17

### Added
- Rotate an image while viewing it large (#16): a new button to the left of the close button turns it 90° clockwise per click, and you can still zoom and drag it afterwards. This only affects the current view: the image file isn't changed, and the rotation resets when you switch images or close the viewer.
- Images added to an Excalidraw drawing now follow your settings here too (Bilibili feedback): they are renamed, converted, shrunk and put in the save location. This works for pasting and for dragging in from Finder / Explorer, one or several at a time. `{note}` is the drawing's name without `.excalidraw`, and renaming the drawing renames the images named after it. `{prompt}` doesn't ask inside a drawing and counts as left empty. With **Name pasted and dropped images with a template** off, or with your own image path script set in Excalidraw (`onImageFilePathHook`), Excalidraw saves images its own way as before.
  - When you drag a single image into a drawing and it is saved as WebP, Excalidraw shows its "Insert File From Vault" dialog (WebP and GIF files may be animated, so it asks): choose **as Image** to place it. If you press Esc, the image is already saved in the vault but isn't on the drawing. Pasting, or dragging in several at once, doesn't show the dialog.
  - In old-format drawings (`.excalidraw` files), dropped images are renamed and shrunk but not converted.

### Improved
- Viewing images large on phones and tablets (#16): the previous / next arrows are now at the bottom, on either side of "3 / 7", so they no longer sit on top of the image, and the image stays clear of that strip. If you were typing when you opened the image, the keyboard and editing toolbar are put away first so they don't cover the arrows.
- Pressing a button in the image viewer and releasing outside it no longer closes the viewer.
- The viewer's close button is larger on phones and tablets, so it's easier to tap.

## [0.31.0] - 2026-12-16

### Improved
- Clicking an image in Reading view now opens it in View image (#15): zoom, drag, and step through the note's other images with the arrows, instead of Obsidian's built-in zoom. It follows the **Show layout in Reading view and PDF export** setting; turn that off to get Obsidian's default back. Images inside links still follow the link, and clicks with ⌘/Ctrl or other modifier keys, embeds in canvases, and images in tables and mind maps are left alone.

## [0.30.0] - 2026-12-15

### Added
- Videos can be laid out like images (user feedback). Drag the four corners of `![[video.mp4]]` to resize it; the width goes into the link (`|300`). Alignment, text wrap, captions and side by side work the same as for images, and a video can share a row with images. Supported formats: mp4, webm, mov, mkv and ogv. Clicking the picture still plays, pauses and seeks as usual; to select or move a video, use the small grip in its top-right corner. On phones the grip shows faintly while the video is stopped and hides while it plays, so it never covers the picture. Reading view uses the width you set, too. Image-only tools such as crop and annotate don't appear on videos. With Media Extended turned on, videos keep its player and only images are laid out here.

## [0.29.2] - 2026-12-14

### Changed
- The conflict notice has a new button, Keep it, turn off paste naming (Bilibili feedback): click it to keep using an attachment plugin such as Custom Attachment Location. That plugin handles pasting and naming, while layout, captions and annotation here keep working. The button is in settings too.

### Fixed
- With "Name pasted and dropped images with a template" off, startup still reported a conflict with other attachment plugins. That no longer counts as a conflict; only plugins that also change how images display are still reported.

## [0.29.1] - 2026-12-13

### Fixed
- With the Outliner plugin on, images inside a list or right above one could not be selected ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)).
- In the annotation window, the "Select" button got an extra ring again when pressing Esc after writing a text ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)).

## [0.29.0] - 2026-12-13

### Added
- Right-click an annotated image and choose "Revert to original" ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)): after you confirm, every link to it goes back to the image before annotation, and the annotated copy moves to the trash. It is also in the toolbar's More menu and in reading view. Before, you had to delete every annotation and save.
- Select several annotations ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)): hold Shift and click with the Select tool, or press ⌘A / Ctrl+A for all, then move, recolor, resize or delete them together as one undo step.

## [0.28.0] - 2026-12-13

### Improved
- Text annotations are easier to move (user feedback): with the Text tool, press and drag finished text to move it, or click it to edit. While typing, drag the area just outside the dashed box. Before, only the Select tool could move text.
- When zoomed in while annotating, drag an empty area with the Select tool to move around, without holding Space.
- With a display width set for pasted images, narrower images now keep their own size instead of being enlarged ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)).

### Fixed
- The text box turned solid white when the mouse was over it while annotating, hiding the image underneath (user feedback). It now stays transparent, and the dashed box fits the text.
- Opening the annotation window drew a ring around the Select button, as if it were active, while the Rectangle tool was in use ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)).

## [0.27.0] - 2026-12-13

### Added
- On phones and tablets, a selected image's toolbar now starts with a drag grip. Press and drag it just like dragging an image on desktop: drop beside another image to put them side by side, or between paragraphs to move it (user feedback). Before, swiping over an image only scrolled the page, so images couldn't be arranged side by side.

## [0.26.1] - 2026-12-13

### Fixed
- Images placed side by side on the line right below a list item (with no empty line in between) were split apart in reading view (Bilibili feedback). Markdown counts such a line as part of the list item; reading view now lays them out side by side inside that item, as in Live Preview.

## [0.26.0] - 2026-12-13

### Added
- A "Caption size" setting (Bilibili feedback): captions under images can be a size smaller than body text (the default), the same size, or one or two sizes larger, in Live Preview, Reading view and PDF export.

## [0.25.0] - 2026-12-13

### Added
- Captions can have line breaks (Bilibili feedback): press Shift+Enter while editing a caption for a new line, Enter to save, and the caption shows line by line under the image. Each image's own caption in a row works the same. With "Use alt text as caption" on, a caption with line breaks is kept in the layout comment (a link can't hold a line break); one without stays in the link as before.

## [0.24.0] - 2026-12-12

### Added
- Attachments follow their note when it is renamed or moved to another folder (Bilibili feedback, to replace Attachment Management): images named from the naming template take the new note name, attachments whose save location depends on the note (such as `./assets/{note}`, or Obsidian's attachment location under the note's folder) move to the new place, links in the note follow, emptied old folders are removed, and a notice says how many changed. Only attachments used by that note alone are touched: names you chose yourself keep their name, and images also used by other notes or canvases stay put. With "Name pasted and dropped images with a template" off, nothing happens, so another attachment plugin can do it.

## [0.23.0] - 2026-12-12

### Added
- "Grayscale" in the image menu (Bilibili feedback): like "Invert colors", it edits the original and keeps a backup you can get back with "Restore version before editing"; transparent areas stay transparent. Available in Live Preview, Reading view and the mind map's Edit image menu.
- "Colors" in Batch process: turn images to grayscale or invert them, for the current note, a folder, the whole vault or the images selected in the library. Use it on its own or together with converting, shrinking and renaming; without a format change the images keep their format, and the originals go to the trash. GIF, SVG and annotated images are left alone.

### Improved
- When a pasted or dropped image is not converted even though a format is set, a notice now says why (WeChat group feedback: "converting dropped images sometimes works and sometimes doesn't"). JPG and WebP are not recompressed by default (compressing photos again makes them blurrier; turn on "Recompress JPG and WebP too" to convert them), and a result that would be bigger keeps the original. It shares the "Show how much was saved" switch, and several images share one notice.
- Selecting images in the image library no longer flickers (#13): tiles change their selected state in place instead of the whole grid redrawing, and the preview shows the thumbnail first, then the full image once it loads.
- "Move to folder" in the image library now suggests folders with Obsidian's own suggestion list (#13), styled by your theme and navigable with the arrow keys. Typing a new folder name and pressing Enter still moves to what you typed instead of switching to an existing folder.

## [0.22.1] - 2026-12-12

### Fixed
- Batch processing, and renaming or moving in the image library, missed image links on callout lines where `>` is followed directly by a tab, leaving "could not be found" in the note. Live Preview shows such lines as images, but Obsidian's link index skips them; links are now also found in the note text (code blocks are left alone). Batch processing's "Current note" scope counts these images too.

## [0.22.0] - 2026-12-12

### Added
- The image library can manage other attachments too: pick "Other attachments" in the top dropdown to list PDFs, audio and video, Word / Excel / PowerPoint files, archives and so on. Find the unused ones, rename one or many, move them to another folder (links in notes and canvases follow) or move them to the trash. Tiles show a file-type icon; double-click to open. A file counts as used by the same rules as images: canvases and notes that mention the file name keep it.
- "Invert colors (black background to white)" in the image menu: black backgrounds turn white and white text turns black, handy for reading dark screenshots on e-ink screens. Like rotating, it edits the original file and keeps a backup you can get back with "Restore version before editing"; transparent areas stay transparent. Available in Live Preview, Reading view and the mind map's Edit image menu.

## [0.21.1] - 2026-12-12

### Fixed
- With Media Extended installed, images outside the vault (file:/// links) no longer show a "File URI is not pointing to a media file" box above them. Media Extended treats every file:/// link as media; since this plugin already shows the image, that box is hidden. Real video and audio are still handled by Media Extended.

## [0.21.0] - 2026-12-11

### Improved
- Removing every annotation restores the original (#10): delete all annotations in the annotation window and save, and the note links back to the original image while the annotated copy goes to the trash — no more identical leftover copy.
- One caption instead of two (#11): with "Use alt text as caption" on, the Caption button now edits the text in the link itself (`![[pic.png|this]]`) instead of storing a separate caption, so the two can no longer disagree.

### Fixed
- Pasting an image right after a list marker ("- ") put the image on the next line and left the item empty (#12). The image now goes on that list item; when pasting several, each of the others gets its own item (numbered lists keep counting).


## [0.20.0] - 2026-12-11

### Added
- See how much was saved (#8): after a pasted or dropped image is converted or downsized, a notice shows its size before and after, e.g. "Image compressed: 1.2 MB → 180 KB (85% smaller)", and goes away after a few seconds. Several images at once share one notice; nothing is shown when nothing got smaller. Turn it off with "Show how much was saved" in settings (on by default).
- Type part of the file name yourself (#9): put `{prompt}` in the file name template and you're asked for some text when you paste or drop, with a preview of the resulting name. For example `{YYYY-MM-DD HH_mm }{prompt}` saves "2026-12-11 15_30 sunset.png". Several images at once are asked about once; press Esc, click Skip or leave it empty to drop that part along with the extra separator.

### Fixed
- Spaces inside a date format in braces were dropped: the trailing space in `{YYYY-MM-DD HH_mm }` is now kept.

## [0.19.0] - 2026-12-11

### Added
- Your own date and time format in the file name template (user feedback): `{date:YYYYMMDDHHmmss}`, written as in moment (`YYYY` `MM` `DD` `HH` `mm` `ss` `SSS` and so on, `[text]` kept as is). For example `image-{date:YYYYMMDDHHmmssSS}` saves `image-2026121115304512`. A template like `image-{YYYYMMDDHHmmssSS}` copied from Image auto upload and similar plugins works as is. It works in the folder template too, e.g. `assets/{date:YYYY-MM}`, and batch rename recognizes these names. `{date}` and `{time}` are unchanged.

## [0.18.0] - 2026-12-11

### Added
- What's new: after the plugin updates, a notice in the bottom right says which version it is now, with a button to see what changed. It won't interrupt you. Run "Show what's new" from the command palette at any time, or turn the notice off in settings.

## [0.17.0] - 2026-12-11

### Added
- Center images by default (Bilibili feedback): turn on **Center images by default** in the plugin settings, and images on their own line that you haven't aligned are centered, in both editing and reading views. Pasted images are centered right away. Images you set to left or right keep their alignment, and images in lists and quotes stay where they are. The toolbar, the resize handles, Insert image from library and Make image sizes and alignment uniform all treat centered as the default. You don't need the gogoga theme for this; if you use the theme's **Center images** option, either one is enough. Your notes don't change: turn it off and images are left-aligned again.

## [0.16.1] - 2026-12-10

### Fixed
- Pasting an SVG image copied from a web page left a broken image and a long trail of code like `%22%20viewBox…` in the note (user feedback). SVGs often contain parentheses, as in `rgb(…)` or `url(#…)`, and the image address used to be cut off at the first closing parenthesis. The whole SVG is now saved locally and the link points to the local image.
- SVGs are checked before they are saved. An incomplete one is not saved: the original link stays in the note and a notice says it couldn't be downloaded.

## [0.16.0] - 2026-12-09

### Added
- Limit the length of the note name and the original name in the file name template (Bilibili feedback): `{note:20}` and `{name:20}` keep only the first 20 characters, e.g. `{note:20}-{date}-{seq}`, so long note names don't make long file names. Trailing spaces and dashes are trimmed. It works in the folder template too, and batch rename recognizes the shortened names.
- Edit images in gogoga Mind Map (Bilibili feedback): from Mind Map 1.21.0, right-clicking an image in a node offers **Edit image ▸** with this plugin's crop and rotate, annotate, resize original, straighten perspective and restore tools. Images pasted into a mind map are also named and converted by this plugin, as when pasting in Markdown.

## [0.15.0] - 2026-12-09

### Added
- Click a caption to edit it straight away. You no longer need to select the image and then press the caption button. In a row, clicking an image's own caption edits that one.
- The crop window's width and height can be typed in. The crop box keeps its top-left corner and stays inside the image; with a ratio locked, the other side follows. Each change can be undone with Cmd/Ctrl+Z, and pressing Enter in the box only applies the number.

### Fixed
- Resizing an image that has no width yet, such as a freshly pasted screenshot, now follows the mouse while you drag. Before, the image only jumped to the new size after you let go.
- Images inside headings, such as `### ![[image.png]]`, can now be selected and edited. This is what you get when you paste an image onto a heading topic in mind map mode. They stay headings when resized, but can't be aligned or put in rows.

## [0.14.0] - 2026-12-09

### Added
- Resize a whole side-by-side row or grid: select one of its images and drag any of the four corners around the group. The group scales evenly and remembers its width; drag it back to full size, or use **Reset size** in the right-click menu, to fill the row again.
- Reuse a whole row or grid in another note: right-click an image and choose **Copy link to the whole group**. This adds a block ID to the group's last image line and copies `![[note#^id]]`. Pasted elsewhere, the group shows with the same layout and caption. Embedding the whole note keeps its rows and grids too.
- Images outside the vault, written as `![](file:///…)`, are now laid out like other images: alignment, rows, captions and the image viewer all work. Editing tools that would change the file (crop, annotate and so on) are not offered, so the original file is never touched.

### Improved
- Image host plugins (Image auto upload, Imgur) are no longer flagged as something to turn off. The notice explains that you can keep using the image host by turning off this plugin's paste naming and web image download, and a button turns both off. Layout tools still work on hosted images.

### Fixed
- Excalidraw's **Annotate image in Excalidraw** and **Crop image** commands work on a selected image again ([#7](https://github.com/JackWeiGogoga/gogoga-image/issues/7)). When Excalidraw swaps the image for its drawing, the image's alignment and caption line is removed so it doesn't show as stray text, and an image taken from a row leaves the rest of the row intact. One Cmd/Ctrl+Z undoes the swap.

## [0.13.0] - 2026-12-09

### Added
- Make image sizes and alignment uniform ([#6](https://github.com/JackWeiGogoga/gogoga-image/issues/6)): the command "Make image sizes and alignment uniform", **Make image sizes and alignment uniform in this note** in a note's menu, and, with text selected, **Make selected images uniform in size and alignment** in the editor's right-click menu (only the selected lines change). Give every image the same width or the same height (the width is worked out from each image's own proportions, so nothing is stretched), and/or the same alignment: left, center or right. The window shows how many images will change first. Side-by-side rows and grids already share a height and fill the row, so only their alignment changes; wrapped images and images in lists keep their alignment. One Cmd/Ctrl+Z undoes it all.

## [0.12.0] - 2026-12-08

### Added
- Click an image in a link's hover preview, or in an image opened in its own tab, to open it in the image viewer with zoom and pan ([#5](https://github.com/JackWeiGogoga/gogoga-image/issues/5)). On phones, images opened from a link can now be zoomed too.

### Changed
- With `{md5}` in the file name template, identical images are stored once ([#4](https://github.com/JackWeiGogoga/gogoga-image/issues/4)): pasting or dropping the same image again reuses the existing file instead of saving "xxx-2".
- When batch renaming with an `{md5}` template, images identical to one already in the same folder (such as old "xxx-2" copies) are left as they are, and afterwards you're asked whether to merge them: links in notes and canvases are pointed at the kept image and the duplicates go to the trash.


## [0.11.0] - 2026-12-08

### Added
- Right-clicking an image in Reading view now opens a menu ([#3](https://github.com/JackWeiGogoga/gogoga-image/issues/3)); images in side-by-side rows, grids and web images used to show nothing. It has Copy image and View image (switch to the note's other images with the arrow keys). Images in the vault also get Copy as Base64, Edit image, rotate, Annotate, Resize original, Perspective correction, plus the usual Open in new tab, Rename and so on.
- Web images get "Copy image link" and "Download to vault" in both Reading view and the editor. Downloading saves the image to the attachment location with your naming template and switches this image's link to the local file; in the editor ⌘Z undoes it.

## [0.10.3] - 2026-12-08

### Added
- When the text beside a wrapped image is shorter than the image and the note ends there, clicking the empty space below the image in Live Preview starts a new line under it with the cursor there, instead of pressing Enter over and over (user feedback). The number of wrapped paragraphs is set to the current count; ⌘Z undoes it in one step.

### Fixed
- Clicking the empty space beside an image sometimes looked like it selected the image, brought up another plugin's text formatting bar, and made the cursor flicker between before the image and the start of the next line (user feedback). The slightest mouse movement after pressing (or none at all on Windows) was taken as dragging to select text; now it takes a few pixels.

## [0.10.2] - 2026-12-08

### Fixed
- Wrapped images formatted by Linter: clicking the image no longer brings back the blank line under its comment in Live Preview, so the text beside it stays put instead of jumping down a line and back. The line still shows when you move the cursor into it with the arrow keys, so you can type there.

## [0.10.1] - 2026-12-07

### Fixed
- Dragging an image into the empty space beside another image now puts them side by side, the same as dropping it onto the image. Before, only the image itself counted, and dropping into the empty space beside it just moved the image to another line.

## [0.10.0] - 2026-12-07

### Added
- **Rename** in Batch process: rename existing images with the file name template (for example old "Pasted image …" files); links in notes and canvases follow. `{note}` is the note that uses the image, `{date}` `{time}` are when the image was created; names that already fit the template are kept, so running it again doesn't renumber anything. The template can be changed for one run in the batch window.
- `{random}` in the file name template: 6 random lowercase letters and digits, or `{random:8}` for another length. Useful if you'd rather not use sequence numbers.
- Two items in a note's menu (file list, tab, and **More options** at the top right): **Download web images** saves the note's web images locally and switches the links; **Batch process images in this note (rename, convert)** opens Batch process for just that note.
- **Rotate left 90°** and **Rotate right 90°** in the right-click menu: rotate without opening the editor. Like saving from the editor, ⌘Z in the note switches back, as does "Restore version before editing".
- **Italic captions** setting (off by default): captions under images show in italics, in Live Preview and Reading view.
- With gogoga Table installed, images pasted into its table cells are saved with this plugin's file name template, format and folder too (before, they were named "Pasted image …"). Needs gogoga Table 0.42.0.

### Changed
- Right-click **Join with images below**: when both blocks are single rows that fit in one row together (4 images at most), they're now put side by side, and the menu item reads **Put side by side with images below**. Before, two single images joined into two stacked rows that only looked closer together, and you had to click **Put in one row** as well. Blocks that don't fit in one row are still stacked into a multi-row grid.

### Fixed
- In Live Preview, with text wrapping on, the first line of a list after the image slid under the image and the following lines were indented far to the right; turning wrapping off left the list indentation broken. Lists now sit beside the image with normal hanging and nested indentation, and go back to normal when wrapping is turned off.
- Clicking the empty space beside an image (to its left or right) selected the image and showed the toolbar, which covered the line above, and you couldn't drag from there to select text. Clicking there now places the cursor like clicking at the end of a line, and dragging selects text; clicking the image itself still selects it.
- Pasting an image into a table added extra `<br>` in a Live Preview table cell, and split the row in Source mode. In a table the image now goes right at the cursor, without line breaks.
- Dragging the gap between side-by-side images cropped them, so it looked like only the visible part shrank. After dragging the gap, each image now scales as a whole at its own aspect ratio, and images of different heights line up at the bottom; double-click the gap to go back to equal heights.
- Right-click **Copy image** reported "Copy failed". The image file is now copied directly, and formats other than PNG are converted to PNG.
- With an image on the first (or last) line of a note, ⌘A / Ctrl+A didn't select it, so deleting everything left the image behind.

## [0.9.0] - 2026-12-07

### Added
- Works with the gogoga theme's new **Center images** option. Image blocks you haven't aligned follow it and are centered; blocks you set to left, center or right keep their alignment, and choosing left on a centered block now really stays left. The Insert image dialog starts from the same default.

### Fixed
- In Live Preview, after formatting a note with Linter, the text next to a wrapped image started one line below the top of the image ([#2](https://github.com/JackWeiGogoga/gogoga-image/issues/2)). Linter also puts an empty line under the `<!-- gogoga-image -->` comment, and that line took up a line of height. It's now folded away in Live Preview, the same as in reading view, without changing the note; it shows again when the cursor is on it, so you can still type there.
- After changing an image block's layout (alignment, wrap, rows) in the editor, reading view could keep showing the old layout until the note was reopened. Reading view now redraws the block as soon as its layout changes.

## [0.8.0] - 2026-12-06

### Added
- Paste images one after another and they join the same block (user feedback). Right after pasting an image, or with the cursor at the end of an image block or on the empty line right below it, the next pasted image goes next to it, up to 4 per row and then on a new row of a grid. Leave an empty line, or put the cursor in a paragraph, to paste an image on its own. Dropped images and wrapped images are not joined. Follows the "Put several pasted images side by side" setting. ⌘Z undoes just the last paste.

## [0.7.0] - 2026-12-06

### Added
- Zoom while annotating (user feedback). Small images were hard to draw on precisely, and large ones were shrunk too far to see. Zoom with ⌘/Ctrl + scroll or a trackpad pinch (centered on the pointer), ⌘+ / ⌘- / ⌘0, or the zoom buttons in the toolbar; click the percentage to fit the window again. When zoomed in, scroll or hold Space and drag to move around (middle-button drag works too). On a phone, pinch with two fingers to zoom and drag with two fingers to move; one finger still draws. Zooming only changes the view: line widths, text size and the saved image stay the same.

### Fixed
- In a row or grid, clicking the 2nd or 3rd image still showed the toolbar over the first image, so it looked like you were editing the first one (user feedback). The toolbar now sits above the image you clicked, and in a grid above that image's row.
- Images added with Obsidian's **Insert attachment** (the command, or the attachment button in the phone toolbar) weren't renamed by the template or converted, unlike pasted or dropped images (user feedback). They now get the same naming, format conversion and save folder as pasted images. Other files are left as they are.
- After formatting a note with Linter, wrap, alignment, captions and rows stopped working ([#2](https://github.com/JackWeiGogoga/gogoga-image/issues/2)). Linter's "Paragraph blank lines" rule puts an empty line between every two lines, which separated the `<!-- gogoga-image -->` comment from its image and the images of a row from each other. Images and their comment separated only by empty lines now still count as one block, in the editor, reading view and PDF export. Opening the note doesn't change it; when you change that block's layout, its lines are joined back together.

## [0.6.0] - 2026-12-06

### Added
- Click between two images to add an empty line there (user feedback). When two images sit on back-to-back lines with no empty line between them, there was nowhere to click to type between them. Now an insertion line shows when you move the mouse over the gap between them, and a click adds an empty line there with the cursor on it. The same works above an image on the first line of a note. ⌘Z removes the line again.
- Multi-row grids (user feedback). One image block can now hold several rows. Each row fills the width and all rows are the same width, with no cropping. Drag an image to the top or bottom edge of a row to put it on a row of its own, or between two images in another row to add it to that row (up to 4 per row, 40 per block). In the right-click menu, **Arrange as grid: N per row** splits a block into rows, **Put in one row** joins them back, and **Join with images below** pulls in the next image block when only empty lines separate them. Inserting, pasting or dropping more than 4 images at once now makes one grid instead of several blocks. Each image's caption shows under its own row. Also in reading view and PDF export. Without the plugin, the images still show one by one.

## [0.5.0] - 2026-12-06

### Added
- Each image in a row can have its own caption, shown under that image. With an image in a row selected, the toolbar's caption button edits that image's caption; **Row caption** in the right-click menu edits the caption under the whole row.

### Fixed
- Dragging two captioned images into a row lost the second image's caption. Both captions now stay, each under its own image, and splitting an image out of the row takes its caption with it. Also in reading view and PDF export.
- With themes like Blue Topaz, clicking an image showed no toolbar, or you had to scroll inside the image block to find it. These themes make blocks in the editor scroll on their own, which clipped the toolbar above the image. Image blocks no longer scroll, so the toolbar shows as usual.

## [0.4.0] - 2026-12-06

### Added
- Several images written next to each other on one line (`![[a.png]]![[b.png]]`, up to 4) now count as a row: they show side by side, and a click brings up the toolbar, so dragging the gap, deleting and aligning all work. Clicking doesn't change the note; the line is split into one image per line plus a row comment only when you change the layout, and ⌘Z brings the original line back in one step. They show as a row in reading view and PDF export too.
- Display width for pasted images (setting): pasted and dropped images are written with `|width`, so you don't have to shrink them one by one. Not set by default.
- Several images pasted or dropped at once go side by side (up to 4 per row, the rest on new rows). On by default; you can turn it off in settings.
- "This note" in the image library: run "Show images in this note", or pick "This note" in the folder dropdown, to see only the images this note uses, in the order they appear. It follows you when you switch notes. In the details panel this note's references come first; click one to jump to the line.

### Fixed
- Markdown image links without alt text (`![](a.png)`) got their width written as `![300](a.png)`, which Obsidian and the plugin read as alt text, so the width didn't apply. They're now written as `![|300](a.png)`.

## [0.3.1] - 2026-12-06

### Added
- Select several images in the library on phones and tablets: long-press an image to start selecting, then tap to add or remove; clearing the selection ends it, and a long-press while selecting opens the menu.
- Library tiles grow to fill each row instead of leaving a gap on the right.

### Fixed
- On phones, the library's search box was hidden under the title bar and the last row under the bottom navigation bar. The filters now sit on one scrollable line, and a one-line hint shows when nothing is selected.
- Pressing Esc in the library (including Esc to close a context menu) switched to the note behind it.
- With the viewer opened from the library, Esc cleared the selection instead of closing the viewer, and Delete asked to delete the image.
- After restarting Obsidian, "Insert into note" said to open a note first when the note's tab had not been opened yet.
- After inserting from the library you stayed in the library and could not see the result; it now switches to the note. On phones, the insert dialog and the note no longer pop up the keyboard.
- The preview in the library's side panel needed a double-click to open the viewer; a single click (tap) now does.
- In English, the default bulk-rename pattern was the Chinese `{原名}`; it is now `{name}`.

## [0.3.0] - 2026-12-06

### Added
- Image library (command "Open image library", the ribbon icon, or the settings page): every image in the vault on one page as a thumbnail grid that stays smooth in large vaults (only the tiles near the screen are drawn; thumbnails are cached in the plugin folder). Search by name or path, filter by folder or used / unused, sort by modified time, size, name or how many notes use it, and group by folder, month or format. The side panel shows size, dimensions and every note that uses the image; click one to jump to that line. Click, ⌘/Ctrl-click, Shift-click and ⌘A select images; rename one or many (with `{name}` `{seq}` `{date}`), move to a folder, move to the trash, batch process or insert into a note. Links in notes and canvases follow renames and moves, written the way they were (file name only, full or relative path, wiki or Markdown).
- "Clean up unused images" now opens the image library filtered to unused images, with the same rules as before (images used in canvases, mentioned in a note's text, or kept as the original of an annotated image are never listed).
- Insert from the library (command "Insert image from library", or "Insert into note" in the library): pick images from a thumbnail grid, choose alignment, text wrap and a caption first, and insert them in one go. Several images become a row in the order you picked them (up to 4 per row, the rest on the next row).
- Save location with variables: `{note}` `{notefolder}` `{date}` `{year}` `{month}` `{day}`, and `./` for a folder next to the note, e.g. `./assets/{note}`. Empty uses Obsidian's attachment location as before.
- More formats: HEIC (iPhone photos) and TIFF are converted to a format that displays when pasted or dropped; PNG is a new target format; quality is a number from 10 to 100 (the old three levels carry over); JPG and WebP can optionally be recompressed too.
- Shrink large images when saving: limit the long side, the width or the height (never enlarged). Right-click an image and choose "Resize original" to shrink a single one; the width shown in your note stays and ⌘Z in the note switches back.
- Batch process existing images in the current note, a folder, the whole vault or the ones selected in the library: convert the format, change quality, shrink. Changed extensions update links in notes and canvases, originals go to the trash, annotated images, GIF and SVG are left alone, and you can stop halfway.
- ⌘/Ctrl + scroll wheel (or a trackpad pinch) over a single image changes its width; it's written once you stop, as one undo step.
- Right-click "Copy as Base64" puts the image on the clipboard as a `data:` URL.
- Right-click "Invert colors in dark theme": screenshots and charts with a white background no longer glare in dark mode (light theme and the file are unchanged).
- Right-click "Straighten perspective": drag four corners onto a slide, whiteboard or sheet of paper photographed at an angle and save it as an upright rectangle. Undo works as with crop.

### Fixed
- Small images in a row were stretched to fill the line and turned blurry. A row is now no wider than its images at their natural size; reading view did the same after the first render ([#1](https://github.com/JackWeiGogoga/gogoga-image/issues/1)).

## [0.2.0] - 2026-12-05

### Added
- Images in list items work now: when a list item holds just one image (`- ![[a.png|300]]`, indented or numbered lists too), click it to get the toolbar. Resizing by the edges or corners (the list marker is kept), crop, annotate, show source, the right-click menu and the image viewer all work. Align, wrap and caption need a layout comment that would break the list, so they are greyed out with the reason, and the image can't be dragged next to others. With it selected, Enter starts a new list item (numbered lists count up).
- Switch to the previous / next image in the viewer: ←/→ (↑/↓ and PageUp/PageDown too), the arrow buttons on both sides, or swipe left / right when not zoomed in. The bottom right shows "n / total", and it stops at either end. Every image the plugin handles in the note counts, including ones off screen that aren't drawn yet and images in lists.
- Drag any of the four corners of a single image to resize it (as most apps do), keeping its proportions; for centred images a horizontal drag counts double, like dragging the sides.

### Improved
- The right-click menu keeps Obsidian's own items (they disappeared once the plugin took over). **Delete image** asks first and moves the file to the trash per your deletion setting, like Obsidian does; the plugin's old **Delete** is now **Remove image**.
- Click the wrap button again to turn wrapping off; **Remove wrap** is also in the right-click menu.

### Fixed
- Clicking another image while the right-click menu was open didn't close the menu.
- Exporting to PDF lost the image layout (centring, rows, captions and wrapping). The exported PDF now matches the note.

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

[Unreleased]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.35.0...HEAD
[0.35.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.34.1...0.35.0
[0.34.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.34.0...0.34.1
[0.34.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.33.2...0.34.0
[0.33.2]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.33.1...0.33.2
[0.33.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.33.0...0.33.1
[0.33.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.32.0...0.33.0
[0.32.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.31.0...0.32.0
[0.31.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.30.0...0.31.0
[0.30.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.29.2...0.30.0
[0.29.2]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.29.1...0.29.2
[0.29.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.29.0...0.29.1
[0.29.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.28.0...0.29.0
[0.28.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.27.0...0.28.0
[0.27.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.26.1...0.27.0
[0.26.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.26.0...0.26.1
[0.26.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.25.0...0.26.0
[0.25.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.24.0...0.25.0
[0.24.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.23.0...0.24.0
[0.23.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.22.1...0.23.0
[0.22.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.22.0...0.22.1
[0.22.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.21.1...0.22.0
[0.21.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.21.0...0.21.1
[0.21.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.20.0...0.21.0
[0.20.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.19.0...0.20.0
[0.19.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.18.0...0.19.0
[0.18.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.17.0...0.18.0
[0.17.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.16.1...0.17.0
[0.16.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.16.0...0.16.1
[0.16.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.15.0...0.16.0
[0.15.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.14.0...0.15.0
[0.14.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.13.0...0.14.0
[0.13.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.12.0...0.13.0
[0.12.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.11.0...0.12.0
[0.11.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.10.3...0.11.0
[0.10.3]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.10.2...0.10.3
[0.10.2]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.10.1...0.10.2
[0.10.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.10.0...0.10.1
[0.10.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.9.0...0.10.0
[0.9.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.8.0...0.9.0
[0.8.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.7.0...0.8.0
[0.7.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.6.0...0.7.0
[0.6.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.5.0...0.6.0
[0.5.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.4.0...0.5.0
[0.4.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.3.1...0.4.0
[0.3.1]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.3.0...0.3.1
[0.3.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.2.0...0.3.0
[0.2.0]: https://github.com/JackWeiGogoga/gogoga-image/compare/0.1.0...0.2.0
[0.1.0]: https://github.com/JackWeiGogoga/gogoga-image/releases/tag/0.1.0
