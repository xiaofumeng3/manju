/**
 * Toonflow AI供应商模板
 * @version 2.1
 */
// ============================================================
// 类型定义
// ============================================================
type VideoMode =
  | "singleImage"
  | "startEndRequired"
  | "endFrameOptional"
  | "startFrameOptional"
  | "text"
  | (`videoReference:${number}` | `imageReference:${number}` | `audioReference:${number}`)[];
interface TextModel {
  name: string;
  modelName: string;
  type: "text";
  think: boolean;
}
interface ImageModel {
  name: string;
  modelName: string;
  type: "image";
  mode: ("text" | "singleImage" | "multiReference")[];
  associationSkills?: string;
}
interface VideoModel {
  name: string;
  modelName: string;
  type: "video";
  mode: VideoMode[];
  associationSkills?: string;
  audio: "optional" | false | true;
  durationResolutionMap: { duration: number[]; resolution: string[] }[];
}
interface TTSModel {
  name: string;
  modelName: string;
  type: "tts";
  voices: { title: string; voice: string }[];
}
type ReferenceList = { type: "image"; base64: string } | { type: "audio"; base64: string } | { type: "video"; base64: string };
interface VendorConfig {
  id: string;
  version: string;
  name: string;
  author: string;
  description?: string;
  icon?: string;
  inputs: { key: string; label: string; type: "text" | "password" | "url"; required: boolean; placeholder?: string }[];
  inputValues: Record<string, string>;
  models: (TextModel | ImageModel | VideoModel | TTSModel)[];
}
interface ImageConfig {
  prompt: string;
  referenceList?: Extract<ReferenceList, { type: "image" }>[];
  size: "1K" | "2K" | "4K";
  aspectRatio: `${number}:${number}`;
}
interface VideoConfig {
  duration: number;
  resolution: string;
  aspectRatio: "16:9" | "9:16";
  prompt: string;
  imageBase64?: string[];
  audio?: boolean;
  mode: VideoMode[];
}
interface TTSConfig {
  text: string;
  voice: string;
  speechRate: number;
  pitchRate: number;
  volume: number;
}
interface PollResult {
  completed: boolean;
  data?: string;
  error?: string;
}
// ============================================================
// 全局声明
// ============================================================
declare const axios: any;
declare const FormData: any;
declare const logger: (msg: string) => void;
declare const base64ToBuffer: (base64: string) => any;
declare const jsonwebtoken: any;
declare const zipImage: (base64: string, size: number) => Promise<string>;
declare const zipImageResolution: (base64: string, w: number, h: number) => Promise<string>;
declare const mergeImages: (base64Arr: string[], maxSize?: string) => Promise<string>;
declare const urlToBase64: (url: string) => Promise<string>;
declare const pollTask: (fn: () => Promise<PollResult>, interval?: number, timeout?: number) => Promise<PollResult>;
declare const createOpenAI: any;
declare const createDeepSeek: any;
declare const createZhipu: any;
declare const createQwen: any;
declare const createAnthropic: any;
declare const createOpenAICompatible: any;
declare const createXai: any;
declare const createMinimax: any;
declare const createGoogleGenerativeAI: any;
declare const exports: {
  vendor: VendorConfig;
  textRequest: (m: TextModel, t: boolean, tl: 0 | 1 | 2 | 3) => any;
  imageRequest: (c: ImageConfig, m: ImageModel) => Promise<string>;
  videoRequest: (c: VideoConfig, m: VideoModel) => Promise<string>;
  ttsRequest: (c: TTSConfig, m: TTSModel) => Promise<string>;
  checkForUpdates?: () => Promise<{ hasUpdate: boolean; latestVersion: string; notice: string }>;
  updateVendor?: () => Promise<string>;
};
// ============================================================
// 供应商配置
// ============================================================
const vendor: VendorConfig = {
  id: "openai",
  version: "2.1",
  author: "Toonflow",
  name: "OpenAI标准接口",
  description: "OpenAI标准格式接口，可修改请求地址并手动添加模型。",
  icon: "",
  inputs: [
    { key: "apiKey", label: "API密钥", type: "password", required: true },
    { key: "baseUrl", label: "请求地址", type: "url", required: true, placeholder: "以v1结束，示例：https://api.openai.com/v1" },
  ],
  inputValues: {
    apiKey: "",
    baseUrl: "https://api.openai.com/v1",
  },
  models: [
    { name: "GPT-4o", modelName: "gpt-4o", type: "text", think: false },
    { name: "GPT-4.1", modelName: "gpt-4.1", type: "text", think: false },
    { name: "GPT-5.1", modelName: "gpt-5.1", type: "text", think: false },
    { name: "GPT-5.2", modelName: "gpt-5.2", type: "text", think: false },
    { name: "GPT-5.4", modelName: "gpt-5.4", type: "text", think: false },
    { name: "GPT Image 2", modelName: "gpt-image-2", type: "image", mode: ["text", "singleImage", "multiReference"] },
  ],
};
// ============================================================
// 适配器函数
// ============================================================
const textRequest = (model: TextModel, think: boolean, thinkLevel: 0 | 1 | 2 | 3) => {
  if (!vendor.inputValues.apiKey) throw new Error("缺少API Key");
  const apiKey = vendor.inputValues.apiKey.replace(/^Bearer\s+/i, "");
  return createOpenAI({ baseURL: vendor.inputValues.baseUrl, apiKey }).chat(model.modelName);
};
const imageRequest = async (config: ImageConfig, model: ImageModel): Promise<string> => {
  if (!vendor.inputValues.apiKey) throw new Error("缺少API Key");
  if (!config.prompt?.trim()) throw new Error("图片提示词不能为空");

  const apiKey = vendor.inputValues.apiKey.replace(/^Bearer\s+/i, "");
  const baseUrl = vendor.inputValues.baseUrl.replace(/\/+$/, "");
  const references = (config.referenceList || []).filter((item) => item.type === "image" && item.base64);
  const [ratioWidth, ratioHeight] = config.aspectRatio.split(":").map(Number);
  const isLandscape = ratioWidth > ratioHeight;
  const isPortrait = ratioHeight > ratioWidth;

  const outputSize = (() => {
    if (config.size === "4K") {
      if (isLandscape) return "3840x2160";
      if (isPortrait) return "2160x3840";
      return "2048x2048";
    }
    if (config.size === "2K") {
      if (isLandscape) return "2048x1152";
      if (isPortrait) return "1152x2048";
      return "2048x2048";
    }
    if (isLandscape) return "1536x1024";
    if (isPortrait) return "1024x1536";
    return "1024x1024";
  })();

  const quality = config.size === "1K" ? "medium" : "high";
  const authHeaders = { Authorization: `Bearer ${apiKey}` };
  let response: any;

  try {
    if (references.length === 0) {
      logger(`[OpenAI Image] POST ${baseUrl}/images/generations`);
      logger(`[OpenAI Image] 文生图: ${model.modelName}, ${outputSize}, ${quality}`);
      response = await axios.post(
        `${baseUrl}/images/generations`,
        {
          model: model.modelName,
          prompt: config.prompt,
          size: outputSize,
          quality,
          n: 1,
        },
        {
          headers: { ...authHeaders, "Content-Type": "application/json" },
          timeout: 600000,
        },
      );
    } else {
      logger(`[OpenAI Image] POST ${baseUrl}/images/edits`);
      logger(`[OpenAI Image] 参考图生成: ${model.modelName}, 图片数=${references.length}, ${outputSize}, ${quality}`);
      const form = new FormData();
      form.append("model", model.modelName);
      form.append("prompt", config.prompt);
      form.append("size", outputSize);
      form.append("quality", quality);
      form.append("n", "1");

      references.forEach((reference, index) => {
        const mime = reference.base64.match(/^data:([^;]+);base64,/)?.[1] || "image/png";
        const extension = mime.includes("jpeg") ? "jpg" : mime.split("/")[1] || "png";
        form.append("image[]", base64ToBuffer(reference.base64), {
          filename: `toonflow-reference-${index}.${extension}`,
          contentType: mime,
        });
      });

      response = await axios.post(`${baseUrl}/images/edits`, form, {
        headers: { ...authHeaders, ...form.getHeaders() },
        timeout: 600000,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
      });
    }
  } catch (error: any) {
    const status = error?.response?.status;
    const detail = error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || String(error);
    throw new Error(`OpenAI GPT Image 2 请求失败${status ? ` (${status})` : ""}：${detail}`);
  }

  const imageBase64 = response?.data?.data?.[0]?.b64_json;
  const imageUrl = response?.data?.data?.[0]?.url;
  if (imageBase64) return `data:image/png;base64,${imageBase64}`;
  if (imageUrl) return await urlToBase64(imageUrl);
  throw new Error(`OpenAI GPT Image 2 未返回图片：${JSON.stringify(response?.data || {})}`);
};
const videoRequest = async (config: VideoConfig, model: VideoModel): Promise<string> => {
  return "";
};
const ttsRequest = async (config: TTSConfig, model: TTSModel): Promise<string> => {
  return "";
};
const checkForUpdates = async (): Promise<{ hasUpdate: boolean; latestVersion: string; notice: string }> => {
  return { hasUpdate: false, latestVersion: "2.1", notice: "" };
};
const updateVendor = async (): Promise<string> => {
  return "";
};
// ============================================================
// 导出
// ============================================================
exports.vendor = vendor;
exports.textRequest = textRequest;
exports.imageRequest = imageRequest;
exports.videoRequest = videoRequest;
exports.ttsRequest = ttsRequest;
exports.checkForUpdates = checkForUpdates;
exports.updateVendor = updateVendor;
export {};
