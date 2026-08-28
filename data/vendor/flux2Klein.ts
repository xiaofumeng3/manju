interface ImageModel {
  name: string;
  modelName: string;
  type: "image";
  mode: "text"[];
}

interface ImageConfig {
  prompt: string;
  size: "1K" | "2K" | "4K";
  aspectRatio: `${number}:${number}`;
}

interface VendorConfig {
  id: string;
  version: string;
  name: string;
  author: string;
  description?: string;
  inputs: { key: string; label: string; type: "text" | "password" | "url"; required: boolean; placeholder?: string }[];
  inputValues: Record<string, string>;
  models: ImageModel[];
}

declare const axios: any;
declare const http: any;
declare const logger: (message: unknown) => void;
declare const urlToBase64: (url: string) => Promise<string>;
declare const exports: Record<string, any>;

const vendor: VendorConfig = {
  id: "flux2Klein",
  version: "2.0",
  name: "FLUX.2 klein Local",
  author: "Toonflow",
  description: "调用本地 FLUX.2 klein HTTP 图片服务（POST /v1/images）。",
  inputs: [
    { key: "baseUrl", label: "FLUX.2 服务地址", type: "url", required: true, placeholder: "http://127.0.0.1:8092" },
    { key: "steps", label: "推理步数", type: "text", required: false, placeholder: "4" },
    { key: "apiKey", label: "认证令牌（可选）", type: "password", required: false, placeholder: "Bearer Token" },
  ],
  inputValues: {
    baseUrl: "http://127.0.0.1:8092",
    steps: "4",
    apiKey: "",
  },
  models: [
    {
      name: "FLUX.2 klein 4B",
      modelName: "flux2-klein-4b-local",
      type: "image",
      mode: ["text"],
    },
  ],
};

const getDimensions = (size: ImageConfig["size"], aspectRatio: string) => {
  const [rawWidth, rawHeight] = aspectRatio.split(":").map(Number);
  const ratioWidth = rawWidth > 0 ? rawWidth : 1;
  const ratioHeight = rawHeight > 0 ? rawHeight : 1;
  const longSide = size === "4K" ? 4096 : size === "2K" ? 2048 : 1024;
  const landscape = ratioWidth >= ratioHeight;
  const width = landscape ? longSide : (longSide * ratioWidth) / ratioHeight;
  const height = landscape ? (longSide * ratioHeight) / ratioWidth : longSide;
  const align16 = (value: number) => Math.max(64, Math.round(value / 16) * 16);
  return { width: align16(width), height: align16(height) };
};

const responseToBase64 = async (response: any): Promise<string> => {
  const contentType = String(response.headers?.["content-type"] || "").toLowerCase();
  if (!contentType.includes("json")) return response.data.toString("base64");

  const payload = JSON.parse(response.data.toString("utf8"));
  const image = payload.image || payload.base64 || payload.b64_json || payload.data?.image || payload.data?.base64 || payload.data?.b64_json;
  if (typeof image === "string" && image) return image;
  const url = payload.url || payload.data?.url;
  if (typeof url === "string" && url) return urlToBase64(url);
  throw new Error(`FLUX.2 服务未返回图片：${JSON.stringify(payload)}`);
};

const responseErrorText = (response: any): string => {
  const data = response?.data;
  if (data == null) return "无响应正文";
  try {
    const text = typeof data === "string" ? data : data.toString("utf8");
    if (!text) return "无响应正文";
    try {
      const json = JSON.parse(text);
      return json.detail || json.error?.message || json.message || text;
    } catch {
      return text;
    }
  } catch {
    return String(data);
  }
};

const textRequest = () => undefined;

const imageRequest = async (config: ImageConfig, _model: ImageModel): Promise<string> => {
  if (!vendor.inputValues.baseUrl) throw new Error("缺少 FLUX.2 服务地址");
  const { width, height } = getDimensions(config.size, config.aspectRatio);
  const steps = Math.max(1, Math.min(100, parseInt(vendor.inputValues.steps, 10) || 4));
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (vendor.inputValues.apiKey) headers.Authorization = `Bearer ${vendor.inputValues.apiKey.replace(/^Bearer\s+/i, "")}`;

  const body: Record<string, any> = {
    prompt: config.prompt,
    width,
    height,
    num_inference_steps: steps,
    seed: Math.floor(Math.random() * 2147483647),
  };
  const endpoint = `${vendor.inputValues.baseUrl.replace(/\/+$/, "")}/v1/images`;
  logger(`[FLUX.2 klein] POST ${endpoint}, ${width}x${height}, steps=${steps}`);
  logger(`[FLUX.2 klein] 请求参数：${JSON.stringify(body)}`);
  try {
    const payload = JSON.stringify(body);
    const response = await new Promise<any>((resolve, reject) => {
      const request = http.request(
        endpoint,
        {
          method: "POST",
          agent: false,
          headers: { ...headers, Connection: "close" },
        },
        (incoming: any) => {
          const chunks: any[] = [];
          incoming.on("data", (chunk: any) => chunks.push(chunk));
          incoming.on("end", () => {
            const data = chunks.length ? chunks[0].constructor.concat(chunks) : "";
            resolve({ status: incoming.statusCode || 0, headers: incoming.headers || {}, data });
          });
        },
      );
      request.setTimeout(1800000, () => request.destroy(new Error("FLUX.2 请求超时")));
      request.on("error", reject);
      request.end(payload);
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}：${responseErrorText(response)}`);
    }
    return await responseToBase64(response);
  } catch (error: any) {
    const detail = error?.response ? `HTTP ${error.response.status}：${responseErrorText(error.response)}` : error?.message || String(error);
    throw new Error(`FLUX.2 图片生成失败：${detail}`);
  }
};

const videoRequest = async () => "";
const ttsRequest = async () => "";

exports.vendor = vendor;
exports.textRequest = textRequest;
exports.imageRequest = imageRequest;
exports.videoRequest = videoRequest;
exports.ttsRequest = ttsRequest;

export {};
