# Spritely Foundry V1.6

[直接打开八方向动画制作工具](https://john-hua.github.io/spritely-foundry-site/)

免费使用，无需登录或安装。用桌面版 Chrome 或 Edge 打开网页，导入 GLB、glTF 或 OBJ 模型，即可生成多方向精灵图。模型解析、预览和导出都在浏览器中完成。

## 快速上手

1. 点击「载入 Fox 动画示例」，也可以拖入自己的模型。使用 glTF 时请一并拖入相关的贴图和 .bin 文件。
2. 选择动画，设置方向数、每方向帧数和单帧尺寸。用「正面校准」确定角色朝向，在「导出视角」检查构图。
3. 点击「生成 Sprite Sheet」。选择 8 个方向时，可在九宫格中同步预览。支持下载 PNG 图集或包含单帧、图集和坐标数据的 ZIP。

## 本地运行

本仓库包含完整网页源码、示例和浏览器依赖。下载并解压后，在仓库根目录启动静态文件服务，例如使用 Python 3 运行以下命令。

```sh
python -m http.server 8765 --bind 127.0.0.1
```

打开 [本地工作台](http://127.0.0.1:8765/)。页面入口为 [index.html](index.html)，渲染与导出逻辑在 [app.js](app.js)，界面样式在 [styles.css](styles.css)。

## 许可

本工具以 [GPL-3.0-only](LICENSE) 发布，工作流参考 [Spritely](https://github.com/peardox/Spritely)。第三方依赖及示例素材的许可见 [Three.js](vendor/three/LICENSE)、[JSZip](vendor/jszip-LICENSE.md) 和 [Fox 示例](examples/LICENSE.md)。
