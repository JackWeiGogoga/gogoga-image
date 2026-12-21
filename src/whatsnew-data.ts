// 构建时由 scripts/gen-whatsnew.mjs 从 CHANGELOG 生成，别直接改
export const WHATS_NEW: { version: string; date: string; zh: string; en: string }[] = [
 {
  "version": "0.33.2",
  "date": "2026-12-21",
  "zh": "### 修复\n- 实时预览里开启图片文字环绕后，可以正常点击图下正文放置光标，也可以拖动鼠标跨行选择文字。",
  "en": "### Fixed\n- In Live Preview, you can now click to place the cursor in text below a wrapped image and drag to select it across lines."
 },
 {
  "version": "0.33.1",
  "date": "2026-12-19",
  "zh": "### 改进\n- 调大了图片标注的文字字号上限。仍有三档可选，小图的最大档从 28 像素增到 40 像素，约增大 43%。",
  "en": "### Improved\n- Text annotations now have a larger maximum font size. On small images, the largest of the three sizes is about 43% larger, going from 28 px to 40 px."
 },
 {
  "version": "0.33.0",
  "date": "2026-12-18",
  "zh": "### 新增\n- 题注模板（#17）：设置里填上「题注模板」，粘贴、拖入图片时自动写上题注，比如 `{日期:YYYY-MM-DD HH:mm} {输入}`。变量和文件名模板一样，冒号、斜杠原样保留；`{序号}` 和文件名里的一致，文件名没有 `{序号}` 时是这次粘贴的第几张；两个模板都有 `{输入}` 时只弹一次框。几张并排时每张各写各的；跟在列表符号「- 」后面的图片、表格里的图片不写题注；「把替代文字当题注」开着时，单张图的题注写进替代文字。默认留空，不写题注。\n\n### 改进\n- 图片库记住上次的筛选条件（#19）：图片 / 其他附件、文件夹、排序、分组，关掉再开、重启 Obsidian 都照旧。「清理未引用的图片」照样筛未引用，类型和文件夹沿用记住的。搜索文字、「本篇笔记」范围、全部 / 未引用 / 已引用不记；记住的文件夹没了就回到全部文件夹。\n- 调整原图尺寸时，如果缩到比笔记里写的显示宽度还小，会去掉链接里的宽度，按新尺寸显示，不再被放大发糊（#18）。\n\n### 修复\n- 转格式时图片偶尔读不出来、或者转换出错：以前粘贴、拖入的图会直接存不下来，「插入附件」的图会悄悄留成原来的格式。现在都会存下原图，并提示「没转成格式（读取或转换时出错），留了原图」；关掉「压缩后提示省了多少」也照样提示。\n- 在引用、callout 里粘贴、拖入图片，或者用「从图片库插入图片」时，图片不再掉到引用外面：新加的每一行都带上和当前行一样的「> 」，两层引用、引用里的列表也一样。光标在只有「> 」的空行上时，图片直接放在这一行；在 callout 标题上时，标题留着不动，图片放到下一行。\n- 引用里、列表里的代码块中粘贴图片，代码块不再从那里断开。",
  "en": "### Added\n- Caption template (#17): fill in **Caption template** in settings and pasted or dropped images get a caption automatically, e.g. `{date:YYYY-MM-DD HH:mm} {prompt}`. It takes the same variables as the file name template, and colons and slashes stay as they are. `{seq}` is the number in the file name, or the image's position in this paste if the file name has no `{seq}`. With `{prompt}` in both templates you're asked once. Images side by side each get their own caption; images right after a list marker (`- `) and images in tables get none. With **Use alt text as caption** on, a single image's caption goes into its alt text. Empty by default: no caption.\n\n### Improved\n- The image library remembers your last choices (#19): images / other attachments, folder, sort and grouping are restored when you open it again, also after restarting Obsidian. \"Clean up unused images\" still shows unused files, now within the remembered type and folder. The search text, the \"This note\" scope and All / Unused / Used aren't remembered; if the remembered folder no longer exists, it goes back to all folders.\n- Resizing an original below the width set in its link now removes that width, so the image shows at its new size instead of being blown up and blurry (#18).\n\n### Fixed\n- When an image occasionally can't be read or encoded during format conversion, pasted and dropped images were not saved at all, and images from \"Insert attachment\" silently stayed in their original format. Now the original is always saved, with a notice that it couldn't be converted and the original was kept. The notice shows even when \"Show how much was saved\" is turned off.\n- Images you paste, drop or insert from the image library inside a quote or callout no longer fall out of it: every new line gets the same `> ` prefix as the current line, including in nested quotes and in lists inside quotes. On an empty `> ` line the image goes on that line; on a callout's title line the title stays whole and the image goes on the next line.\n- Pasting an image into a code block inside a quote or a list no longer splits the code block."
 },
 {
  "version": "0.32.0",
  "date": "2026-12-17",
  "zh": "### 新增\n- 看大图时能临时旋转（#16）：右上角关闭按钮左边多了旋转按钮，点一下顺时针转 90°，转过以后照样能缩放、拖动。只是看的时候转，不改图片文件；切到别的图或关掉就恢复。\n- 在 Excalidraw 画板里添加图片时，也按这里的设置自动改名、转格式、缩小、放进保存文件夹（B 站用户反馈）：粘贴、从访达 / 资源管理器拖入都行，一次几张也行。`{笔记名}` 用画板的名字，不带 `.excalidraw`；画板改名时，按它起名的图片也跟着改。模板里的 `{输入}` 在画板里不弹框，当没填。关掉「粘贴、拖入图片时按模板命名」，或者你在 Excalidraw 里自己设了图片保存脚本（`onImageFilePathHook`），就照 Excalidraw 原来的方式存。\n  - 只拖一张图进画板、存成了 WebP 时，Excalidraw 会弹出「从仓库中嵌入文件」框（WebP、GIF 可能是动图，它要问一下），选「以图像形式」就插进画板；按 Esc 的话图已经存进库里，但画板上没有。粘贴、一次拖入几张不弹这个框。\n  - 旧格式的画板（`.excalidraw` 文件）里拖入的图只改名、缩小，不转格式。\n\n### 改进\n- 手机和平板上看大图（#16）：左右切换的箭头移到底部、「3 / 7」的两边，不再压在图片上；图片会让开底部这一条。正在打字时打开大图，会先收起键盘和编辑工具条，免得盖住箭头。\n- 看大图时，在按钮上按下、挪到按钮外面再松手，不会再把大图关掉。\n- 手机上看大图的关闭按钮大了一圈，更好点。",
  "en": "### Added\n- Rotate an image while viewing it large (#16): a new button to the left of the close button turns it 90° clockwise per click, and you can still zoom and drag it afterwards. This only affects the current view: the image file isn't changed, and the rotation resets when you switch images or close the viewer.\n- Images added to an Excalidraw drawing now follow your settings here too (Bilibili feedback): they are renamed, converted, shrunk and put in the save location. This works for pasting and for dragging in from Finder / Explorer, one or several at a time. `{note}` is the drawing's name without `.excalidraw`, and renaming the drawing renames the images named after it. `{prompt}` doesn't ask inside a drawing and counts as left empty. With **Name pasted and dropped images with a template** off, or with your own image path script set in Excalidraw (`onImageFilePathHook`), Excalidraw saves images its own way as before.\n  - When you drag a single image into a drawing and it is saved as WebP, Excalidraw shows its \"Insert File From Vault\" dialog (WebP and GIF files may be animated, so it asks): choose **as Image** to place it. If you press Esc, the image is already saved in the vault but isn't on the drawing. Pasting, or dragging in several at once, doesn't show the dialog.\n  - In old-format drawings (`.excalidraw` files), dropped images are renamed and shrunk but not converted.\n\n### Improved\n- Viewing images large on phones and tablets (#16): the previous / next arrows are now at the bottom, on either side of \"3 / 7\", so they no longer sit on top of the image, and the image stays clear of that strip. If you were typing when you opened the image, the keyboard and editing toolbar are put away first so they don't cover the arrows.\n- Pressing a button in the image viewer and releasing outside it no longer closes the viewer.\n- The viewer's close button is larger on phones and tablets, so it's easier to tap."
 },
 {
  "version": "0.31.0",
  "date": "2026-12-16",
  "zh": "### 改进\n- 阅读视图里单击图片用「看大图」打开（#15）：能缩放、拖动，左右切到这篇笔记里的其它图，替代 Obsidian 自带的点图放大。跟着设置「阅读视图、导出 PDF 时显示排版」走，关掉就恢复 Obsidian 原样。图片包在链接里时照旧打开链接；按着 ⌘/Ctrl 等修饰键点、白板里的嵌入、表格和脑图里的图不受影响。",
  "en": "### Improved\n- Clicking an image in Reading view now opens it in View image (#15): zoom, drag, and step through the note's other images with the arrows, instead of Obsidian's built-in zoom. It follows the **Show layout in Reading view and PDF export** setting; turn that off to get Obsidian's default back. Images inside links still follow the link, and clicks with ⌘/Ctrl or other modifier keys, embeds in canvases, and images in tables and mind maps are left alone."
 },
 {
  "version": "0.30.0",
  "date": "2026-12-15",
  "zh": "### 新增\n- 视频也能像图片一样排版（群友反馈）：`![[视频.mp4]]` 拖四个角调大小，宽度写进链接（`|300`）；对齐、文字环绕、题注、并排都和图片一样，视频和图片也能排在同一行。支持 mp4、webm、mov、mkv、ogv。点画面照常播放、暂停、拖进度条；要选中或挪位置，按住右上角的小把手。手机上这个把手在视频停着时淡淡地显示，播放时收起来，不挡画面。阅读视图里也按设好的宽度显示。裁剪、标注这些只对图片的功能，视频上不出现。开着 Media Extended 时，视频照旧由它的播放器显示，图片照常排版。",
  "en": "### Added\n- Videos can be laid out like images (user feedback). Drag the four corners of `![[video.mp4]]` to resize it; the width goes into the link (`|300`). Alignment, text wrap, captions and side by side work the same as for images, and a video can share a row with images. Supported formats: mp4, webm, mov, mkv and ogv. Clicking the picture still plays, pauses and seeks as usual; to select or move a video, use the small grip in its top-right corner. On phones the grip shows faintly while the video is stopped and hides while it plays, so it never covers the picture. Reading view uses the width you set, too. Image-only tools such as crop and annotate don't appear on videos. With Media Extended turned on, videos keep its player and only images are laid out here."
 },
 {
  "version": "0.29.2",
  "date": "2026-12-14",
  "zh": "### 改进\n- 冲突提示加了「继续用它，关掉粘贴命名」（B 站用户反馈）：想接着用 Custom Attachment Location 这类附件插件时点一下，粘贴、命名交给它，排版、题注、标注照常用。设置页里也有这个按钮。\n\n### 修复\n- 关掉「粘贴、拖入图片时按模板命名」后，每次启动还是提示和别的附件插件冲突。现在关了就不算冲突；只有也改图片显示的插件才继续提示。",
  "en": "### Changed\n- The conflict notice has a new button, Keep it, turn off paste naming (Bilibili feedback): click it to keep using an attachment plugin such as Custom Attachment Location. That plugin handles pasting and naming, while layout, captions and annotation here keep working. The button is in settings too.\n\n### Fixed\n- With \"Name pasted and dropped images with a template\" off, startup still reported a conflict with other attachment plugins. That no longer counts as a conflict; only plugins that also change how images display are still reported."
 },
 {
  "version": "0.29.1",
  "date": "2026-12-13",
  "zh": "### 修复\n- 和 Outliner 插件一起用时，列表里的图片、列表上面的图片点了选不中（[#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)）。\n- 标注窗口里写完文字、再按 Esc 取消选中时，「选择」按钮上又多一个圈（[#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)）。",
  "en": "### Fixed\n- With the Outliner plugin on, images inside a list or right above one could not be selected ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)).\n- In the annotation window, the \"Select\" button got an extra ring again when pressing Esc after writing a text ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14))."
 },
 {
  "version": "0.29.0",
  "date": "2026-12-13",
  "zh": "### 新增\n- 标注过的图右键多了「恢复成原图」（[#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)）：确认后，用到它的链接都改回标注前的原图，带标注的那张移进回收站。工具条「更多」和阅读视图的右键菜单里也有。原来要打开标注窗口把标注全删掉再保存。\n- 标注能多选了（[#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)）：用「选择」工具按住 Shift 点选几个，或按 ⌘A / Ctrl+A 全选，一起挪动、改颜色、改粗细、删除，撤销算一步。",
  "en": "### Added\n- Right-click an annotated image and choose \"Revert to original\" ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)): after you confirm, every link to it goes back to the image before annotation, and the annotated copy moves to the trash. It is also in the toolbar's More menu and in reading view. Before, you had to delete every annotation and save.\n- Select several annotations ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)): hold Shift and click with the Select tool, or press ⌘A / Ctrl+A for all, then move, recolor, resize or delete them together as one undo step."
 },
 {
  "version": "0.28.0",
  "date": "2026-12-13",
  "zh": "### 改进\n- 标注里的文字更好挪了（B 站用户反馈）：用「文字」工具按住写好的文字就能直接拖，点一下才是改字；正在写的文字框，按住虚线框外面一圈也能拖。原来只有「选择」工具能挪。\n- 标注时放大后，用「选择」工具拖空白处就能挪画面，不用再按住空格。\n- 设了「粘贴后的显示宽度」时，比它窄的图按原尺寸显示，不再放大变糊（[#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)）。\n\n### 修复\n- 标注时鼠标移到正在写的文字框上会变成一块白色，挡住下面的图（B 站用户反馈）。现在底色一直透明，虚线框也贴着文字，不再宽出一截。\n- 打开标注窗口时「选择」按钮上多一个圈，看着像选中了它，其实用的是矩形（[#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)）。",
  "en": "### Improved\n- Text annotations are easier to move (user feedback): with the Text tool, press and drag finished text to move it, or click it to edit. While typing, drag the area just outside the dashed box. Before, only the Select tool could move text.\n- When zoomed in while annotating, drag an empty area with the Select tool to move around, without holding Space.\n- With a display width set for pasted images, narrower images now keep their own size instead of being enlarged ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14)).\n\n### Fixed\n- The text box turned solid white when the mouse was over it while annotating, hiding the image underneath (user feedback). It now stays transparent, and the dashed box fits the text.\n- Opening the annotation window drew a ring around the Select button, as if it were active, while the Rectangle tool was in use ([#14](https://github.com/JackWeiGogoga/gogoga-image/issues/14))."
 }
];
