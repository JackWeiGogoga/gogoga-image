// 构建时由 scripts/gen-whatsnew.mjs 从 CHANGELOG 生成，别直接改
export const WHATS_NEW: { version: string; date: string; zh: string; en: string }[] = [
 {
  "version": "0.24.0",
  "date": "2026-12-12",
  "zh": "### 新增\n- 笔记改名或挪到别的文件夹时，附件跟着走（B 站用户反馈，想用它替代 Attachment Management）：按命名模板起的图片名换成新笔记名，保存位置跟笔记有关的（`./assets/{笔记名}` 这类，或 Obsidian 的附件位置是「当前文件所在文件夹」下的）挪到新位置，笔记里的链接跟着改，挪空的旧文件夹删掉，改完提示一次。只动只被这篇笔记引用的附件：手动起的名字不改名，别的笔记、白板也在用的不动。关掉「粘贴、拖入图片时按模板命名」就不管，交给别的附件插件。",
  "en": "### Added\n- Attachments follow their note when it is renamed or moved to another folder (Bilibili feedback, to replace Attachment Management): images named from the naming template take the new note name, attachments whose save location depends on the note (such as `./assets/{note}`, or Obsidian's attachment location under the note's folder) move to the new place, links in the note follow, emptied old folders are removed, and a notice says how many changed. Only attachments used by that note alone are touched: names you chose yourself keep their name, and images also used by other notes or canvases stay put. With \"Name pasted and dropped images with a template\" off, nothing happens, so another attachment plugin can do it."
 },
 {
  "version": "0.23.0",
  "date": "2026-12-12",
  "zh": "### 新增\n- 图片右键菜单加「转灰度」（B 站用户反馈）：和「反色」一样直接改原图，改前留备份，右键「恢复编辑前的版本」能找回；透明的地方不动。实时预览、阅读视图、脑图的「编辑图片」菜单里都有。\n- 批量处理加「改颜色」：转灰度或反色，当前笔记、文件夹、全库、图片库里选中的图都能一起改。可以只改颜色，也可以同时转格式、缩小、改名；不换格式时按原格式存，原图进回收站。GIF、SVG、标注图不动。\n\n### 改进\n- 粘贴、拖入图片设了转格式却没转时，提示说明原因（微信群反馈「拖图转格式有时成功有时失败」）：JPG、WebP 默认不重新压缩（照片再压一遍会更糊，要转在设置里打开「JPG、WebP 也重新压缩」），转完反而更大的留原图。和「压缩后提示省了多少」用同一个开关，一次几张合成一条。\n- 图片库点选图片不再闪一下（#13）：格子原地换选中状态，不再整片重画；右边预览先显示缩略图，大图加载好再换上。\n- 图片库「移到文件夹」的文件夹候选改用 Obsidian 自己的建议列表（#13），样式跟着主题，能用方向键选；打一个新文件夹名直接按 Enter，还是按打的字挪，不会被换成已有的文件夹。",
  "en": "### Added\n- \"Grayscale\" in the image menu (Bilibili feedback): like \"Invert colors\", it edits the original and keeps a backup you can get back with \"Restore version before editing\"; transparent areas stay transparent. Available in Live Preview, Reading view and the mind map's Edit image menu.\n- \"Colors\" in Batch process: turn images to grayscale or invert them, for the current note, a folder, the whole vault or the images selected in the library. Use it on its own or together with converting, shrinking and renaming; without a format change the images keep their format, and the originals go to the trash. GIF, SVG and annotated images are left alone.\n\n### Improved\n- When a pasted or dropped image is not converted even though a format is set, a notice now says why (WeChat group feedback: \"converting dropped images sometimes works and sometimes doesn't\"). JPG and WebP are not recompressed by default (compressing photos again makes them blurrier; turn on \"Recompress JPG and WebP too\" to convert them), and a result that would be bigger keeps the original. It shares the \"Show how much was saved\" switch, and several images share one notice.\n- Selecting images in the image library no longer flickers (#13): tiles change their selected state in place instead of the whole grid redrawing, and the preview shows the thumbnail first, then the full image once it loads.\n- \"Move to folder\" in the image library now suggests folders with Obsidian's own suggestion list (#13), styled by your theme and navigable with the arrow keys. Typing a new folder name and pressing Enter still moves to what you typed instead of switching to an existing folder."
 },
 {
  "version": "0.22.1",
  "date": "2026-12-12",
  "zh": "### 修复\n- 批量处理、图片库改名、挪文件夹后，引用块里 `>` 后面直接跟 Tab 的那行图片链接没跟着改，笔记里显示「找不到」。这种写法实时预览照样显示成图片，Obsidian 的链接索引里却没有它；现在改链接时也按笔记原文找，代码块里的不动。批量处理「当前笔记」范围也会算上这类图片。",
  "en": "### Fixed\n- Batch processing, and renaming or moving in the image library, missed image links on callout lines where `>` is followed directly by a tab, leaving \"could not be found\" in the note. Live Preview shows such lines as images, but Obsidian's link index skips them; links are now also found in the note text (code blocks are left alone). Batch processing's \"Current note\" scope counts these images too."
 },
 {
  "version": "0.22.0",
  "date": "2026-12-12",
  "zh": "### 新增\n- 图片库可以管理其他附件：顶部下拉选「其他附件」，列出 PDF、音视频、Word / Excel / PPT、压缩包等，能筛出没被引用的、单个或批量改名、移到别的文件夹（笔记、白板里的链接跟着改）、移到回收站。格子里显示文件类型图标，双击打开。判断有没有被引用的规则和图片一样：白板里用到的、笔记原文里提到文件名的都算有用。\n- 图片右键菜单加「反色（黑底变白底）」：黑底变白底、白字变黑字，适合在墨水屏上看黑底截图。和旋转一样直接改原图，改前留备份，能用「恢复编辑前的版本」找回；透明的地方不动。实时预览、阅读视图和脑图里的「编辑图片」都有。",
  "en": "### Added\n- The image library can manage other attachments too: pick \"Other attachments\" in the top dropdown to list PDFs, audio and video, Word / Excel / PowerPoint files, archives and so on. Find the unused ones, rename one or many, move them to another folder (links in notes and canvases follow) or move them to the trash. Tiles show a file-type icon; double-click to open. A file counts as used by the same rules as images: canvases and notes that mention the file name keep it.\n- \"Invert colors (black background to white)\" in the image menu: black backgrounds turn white and white text turns black, handy for reading dark screenshots on e-ink screens. Like rotating, it edits the original file and keeps a backup you can get back with \"Restore version before editing\"; transparent areas stay transparent. Available in Live Preview, Reading view and the mind map's Edit image menu."
 },
 {
  "version": "0.21.1",
  "date": "2026-12-12",
  "zh": "### 修复\n- 同时装了 Media Extended 时，库外图片（file:/// 链接）上方不再多出一个「File URI is not pointing to a media file」的红框。Media Extended 会把所有 file:/// 链接都当成媒体处理；图片已经由本插件显示，这个红框就藏掉了，真正的视频、音频照常由它处理。",
  "en": "### Fixed\n- With Media Extended installed, images outside the vault (file:/// links) no longer show a \"File URI is not pointing to a media file\" box above them. Media Extended treats every file:/// link as media; since this plugin already shows the image, that box is hidden. Real video and audio are still handled by Media Extended."
 },
 {
  "version": "0.21.0",
  "date": "2026-12-11",
  "zh": "### 改进\n- 标注全删了就改回原图（#10）：在标注窗口里把标注都删掉再保存，笔记里的链接改回原图，带标注的那份副本移进回收站，不再留一张和原图一样的副本。\n- 题注和链接里的文字合成一份（#11）：开着「用链接里的文字当题注」时，点图片上的「题注」改的就是链接里的那段文字（`![[图.png|这段]]`），不再另存一份题注，两边不会各写各的。\n\n### 修复\n- 在列表的「- 」后面粘贴图片，图片会另起一行、列表项空着（#12）。现在图片直接接在记号后面，成为这一项的列表图；一次粘几张时，其余各起一项（有序列表序号接着编）。",
  "en": "### Improved\n- Removing every annotation restores the original (#10): delete all annotations in the annotation window and save, and the note links back to the original image while the annotated copy goes to the trash — no more identical leftover copy.\n- One caption instead of two (#11): with \"Use alt text as caption\" on, the Caption button now edits the text in the link itself (`![[pic.png|this]]`) instead of storing a separate caption, so the two can no longer disagree.\n\n### Fixed\n- Pasting an image right after a list marker (\"- \") put the image on the next line and left the item empty (#12). The image now goes on that list item; when pasting several, each of the others gets its own item (numbered lists keep counting)."
 },
 {
  "version": "0.20.0",
  "date": "2026-12-11",
  "zh": "### 新增\n- 压缩后提示省了多少（#8）：粘贴、拖入的图片转了格式或缩小后，右上角提示前后大小，比如「图片已压缩：1.2 MB → 180 KB（省 85%）」，几秒后自动消失。一次几张合成一条；没压缩、没变小时不提示。设置里的「压缩后提示省了多少」可以关，默认开。\n- 文件名里填一段自己的文字（#9）：文件名模板里写 `{输入}`（英文 `{prompt}`），粘贴、拖入后先弹框让你填，框里能看到会起成的文件名，例如 `{YYYY-MM-DD HH_mm }{输入}` 存成「2026-12-11 15_30 海边日落.png」。一次几张只问一次；按 Esc、点「跳过」或者不填，这一段连同多出来的分隔符一起去掉。\n\n### 修复\n- 日期格式写在花括号里的空格被吃掉：`{YYYY-MM-DD HH_mm }` 结尾的空格现在会保留。",
  "en": "### Added\n- See how much was saved (#8): after a pasted or dropped image is converted or downsized, a notice shows its size before and after, e.g. \"Image compressed: 1.2 MB → 180 KB (85% smaller)\", and goes away after a few seconds. Several images at once share one notice; nothing is shown when nothing got smaller. Turn it off with \"Show how much was saved\" in settings (on by default).\n- Type part of the file name yourself (#9): put `{prompt}` in the file name template and you're asked for some text when you paste or drop, with a preview of the resulting name. For example `{YYYY-MM-DD HH_mm }{prompt}` saves \"2026-12-11 15_30 sunset.png\". Several images at once are asked about once; press Esc, click Skip or leave it empty to drop that part along with the extra separator.\n\n### Fixed\n- Spaces inside a date format in braces were dropped: the trailing space in `{YYYY-MM-DD HH_mm }` is now kept."
 },
 {
  "version": "0.19.0",
  "date": "2026-12-11",
  "zh": "### 新增\n- 文件名模板可以自定义日期时间格式（用户反馈）：`{日期:YYYYMMDDHHmmss}`，写法同 moment（`YYYY` `MM` `DD` `HH` `mm` `ss` `SSS` 等，`[文字]` 原样输出），例如 `image-{日期:YYYYMMDDHHmmssSS}` 存成 `image-2026121115304512`。从 Image auto upload 等插件搬来的 `image-{YYYYMMDDHHmmssSS}` 直接能用。保存位置模板也能用，例如 `assets/{日期:YYYY-MM}`；批量改名认得出这样起的名字。原来的 `{日期}` `{时间}` 不变。",
  "en": "### Added\n- Your own date and time format in the file name template (user feedback): `{date:YYYYMMDDHHmmss}`, written as in moment (`YYYY` `MM` `DD` `HH` `mm` `ss` `SSS` and so on, `[text]` kept as is). For example `image-{date:YYYYMMDDHHmmssSS}` saves `image-2026121115304512`. A template like `image-{YYYYMMDDHHmmssSS}` copied from Image auto upload and similar plugins works as is. It works in the folder template too, e.g. `assets/{date:YYYY-MM}`, and batch rename recognizes these names. `{date}` and `{time}` are unchanged."
 },
 {
  "version": "0.18.0",
  "date": "2026-12-11",
  "zh": "### 新增\n- 更新提示：插件更新后，右下角提示一下更新到了哪个版本，带「查看更新内容」按钮，点了才打开，不打断手上的事；命令面板里的「查看更新内容」随时能看，设置里能关。",
  "en": "### Added\n- What's new: after the plugin updates, a notice in the bottom right says which version it is now, with a button to see what changed. It won't interrupt you. Run \"Show what's new\" from the command palette at any time, or turn the notice off in settings."
 },
 {
  "version": "0.17.0",
  "date": "2026-12-11",
  "zh": "### 新增\n- 图片默认居中（B 站反馈）：在插件设置里打开「图片默认居中」，单独一行、没设过对齐的图片就会居中，编辑和阅读视图都生效，粘贴进来的图片直接居中。点过左对齐、右对齐的图片不变，列表和引用里的图片也不动。工具条、改大小的手柄、「从库里插入图片」和「统一图片大小和对齐」都会把居中当成默认。不用装 gogoga 主题；已经在用主题「图片居中」的，两个开关开一个就行。笔记内容不会改，关掉就恢复靠左。",
  "en": "### Added\n- Center images by default (Bilibili feedback): turn on **Center images by default** in the plugin settings, and images on their own line that you haven't aligned are centered, in both editing and reading views. Pasted images are centered right away. Images you set to left or right keep their alignment, and images in lists and quotes stay where they are. The toolbar, the resize handles, Insert image from library and Make image sizes and alignment uniform all treat centered as the default. You don't need the gogoga theme for this; if you use the theme's **Center images** option, either one is enough. Your notes don't change: turn it off and images are left-aligned again."
 }
];
