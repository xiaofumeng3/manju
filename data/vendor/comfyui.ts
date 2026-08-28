type VideoMode =
  | "singleImage"
  | "startEndRequired"
  | "endFrameOptional"
  | "startFrameOptional"
  | "text"
  | (`videoReference:${number}` | `imageReference:${number}` | `audioReference:${number}`)[];

interface VideoModel {
  name: string;
  modelName: string;
  type: "video";
  mode: VideoMode[];
  audio: "optional" | false | true;
  durationResolutionMap: { duration: number[]; resolution: string[] }[];
}

interface VendorConfig {
  id: string;
  version: string;
  name: string;
  author: string;
  description?: string;
  inputs: { key: string; label: string; type: "text" | "password" | "url"; required: boolean; placeholder?: string }[];
  inputValues: Record<string, string>;
  models: VideoModel[];
}

type ReferenceList =
  | { type: "image"; base64: string }
  | { type: "audio"; base64: string }
  | { type: "video"; base64: string };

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
  referenceList?: ReferenceList[];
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

declare const axios: any;
declare const FormData: any;
declare const logger: (message: unknown) => void;
declare const base64ToBuffer: (value: string) => any;
declare const pollTask: (fn: () => Promise<PollResult>, interval?: number, timeout?: number) => Promise<PollResult>;
declare const exports: Record<string, any>;

const vendor: VendorConfig = {
  id: "comfyui",
  version: "2.0",
  name: "ComfyUI Local (H3)",
  author: "Toonflow",
  description: "通过 ComfyUI API Workflow 调用本地 H3 视频工作流。工作流和节点映射均可配置。",
  inputs: [
    { key: "baseUrl", label: "ComfyUI 地址", type: "url", required: true, placeholder: "http://127.0.0.1:8188" },
    { key: "workflowUrl", label: "API Workflow JSON 地址", type: "url", required: false, placeholder: "http://127.0.0.1:8080/h3-api.json" },
    { key: "workflowJson", label: "API Workflow JSON", type: "text", required: false, placeholder: "粘贴 ComfyUI 导出的 API Format JSON" },
    { key: "nodeMap", label: "节点映射 JSON", type: "text", required: true, placeholder: '{"prompt":"6.text","firstImage":"10.image","width":"20.width","height":"20.height","frames":"20.length","fps":"30.fps","seed":"3.seed"}' },
    { key: "negativePrompt", label: "默认负面提示词", type: "text", required: false, placeholder: "low quality, blurry, distorted" },
    { key: "fps", label: "默认 FPS", type: "text", required: false, placeholder: "24" },
    { key: "apiKey", label: "认证令牌（可选）", type: "password", required: false, placeholder: "Bearer Token" },
  ],
  inputValues: {
    baseUrl: "http://127.0.0.1:8188",
    workflowUrl: "",
    workflowJson: "",
    nodeMap: '{"prompt":"6.text","firstImage":"10.image","lastImage":"11.image","width":"20.width","height":"20.height","frames":"20.length","fps":"20.fps","seed":"3.seed"}',
    negativePrompt: "low quality, blurry, distorted anatomy, flicker, jitter, watermark, subtitles",
    fps: "24",
    apiKey: "",
  },
  models: [
    {
      name: "H3 Local Video",
      modelName: "h3-local-video",
      type: "video",
      mode: ["text", "singleImage", "startFrameOptional", "startEndRequired"],
      audio: false,
      durationResolutionMap: [{ duration: [3, 4, 5, 6, 8, 10], resolution: ["480p", "720p", "1080p"] }],
    },
  ],
};

const cleanBaseUrl = () => vendor.inputValues.baseUrl.replace(/\/+$/, "");

const headers = () => {
  const result: Record<string, string> = {};
  if (vendor.inputValues.apiKey) result.Authorization = `Bearer ${vendor.inputValues.apiKey.replace(/^Bearer\s+/i, "")}`;
  return result;
};

const parseJson = (value: string, label: string) => {
  try {
    return JSON.parse(value);
  } catch (error: any) {
    throw new Error(`${label} 不是有效 JSON：${error?.message || error}`);
  }
};

const loadWorkflow = async () => {
  if (vendor.inputValues.workflowJson.trim()) return parseJson(vendor.inputValues.workflowJson, "API Workflow JSON");
  if (!vendor.inputValues.workflowUrl.trim()) throw new Error("请配置 workflowUrl 或 workflowJson");
  const response = await axios.get(vendor.inputValues.workflowUrl, { headers: headers(), proxy: false });
  return response.data;
};

const setWorkflowInput = (workflow: any, mapping: any, key: string, value: unknown, required = false) => {
  const target = mapping[key];
  if (!target) {
    if (required) throw new Error(`nodeMap 缺少 ${key} 映射`);
    return;
  }
  const separator = String(target).indexOf(".");
  if (separator < 1) throw new Error(`nodeMap.${key} 必须使用 节点ID.输入名 格式`);
  const nodeId = String(target).slice(0, separator);
  const inputName = String(target).slice(separator + 1);
  if (!workflow[nodeId]?.inputs) throw new Error(`工作流中找不到节点 ${nodeId}`);
  workflow[nodeId].inputs[inputName] = value;
};

const dimensions = (resolution: string, aspectRatio: string) => {
  const requestedShortSide = parseInt(resolution, 10) || 720;
  // MiniMax H3 uses a 32-pixel grid. Its standard high-quality canvas is
  // 1344x768; passing conventional 1280x720 creates incompatible latent shapes.
  const shortSide = requestedShortSide <= 480 ? 480 : 768;
  const longSide = shortSide === 480 ? 864 : 1344;
  const portrait = aspectRatio === "9:16";
  const width = portrait ? shortSide : longSide;
  const height = portrait ? longSide : shortSide;
  return { width, height };
};

const uploadImage = async (base64: string, index: number) => {
  const mime = base64.match(/^data:([^;]+);base64,/)?.[1] || "image/png";
  const extension = mime.includes("jpeg") ? "jpg" : mime.split("/")[1] || "png";
  const form = new FormData();
  form.append("image", base64ToBuffer(base64), { filename: `toonflow-h3-${Date.now()}-${index}.${extension}`, contentType: mime });
  form.append("type", "input");
  form.append("overwrite", "true");
  const response = await axios.post(`${cleanBaseUrl()}/upload/image`, form, {
    headers: { ...headers(), ...form.getHeaders() },
    proxy: false,
  });
  const data = response.data;
  if (!data?.name) throw new Error(`ComfyUI 上传图片失败：${JSON.stringify(data)}`);
  return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
};

const findOutput = (history: any) => {
  const outputs = history?.outputs || {};
  for (const output of Object.values(outputs) as any[]) {
    for (const key of ["videos", "gifs", "images"]) {
      const files = output?.[key];
      if (Array.isArray(files) && files.length) {
        const file = files[0];
        return { filename: file.filename, subfolder: file.subfolder || "", type: file.type || "output" };
      }
    }
  }
  return null;
};

const textRequest = () => undefined;
const imageRequest = async (_config: ImageConfig) => "";

const videoRequest = async (config: VideoConfig, _model: VideoModel): Promise<string> => {
  if (!vendor.inputValues.baseUrl) throw new Error("缺少 ComfyUI 地址");
  const workflow = await loadWorkflow();
  const mapping = parseJson(vendor.inputValues.nodeMap, "节点映射 JSON");
  const fps = Math.max(1, parseInt(vendor.inputValues.fps, 10) || 24);
  const size = dimensions(config.resolution, config.aspectRatio);
  const images = (config.referenceList || []).filter((item) => item.type === "image") as Extract<ReferenceList, { type: "image" }>[];

  setWorkflowInput(workflow, mapping, "prompt", config.prompt, true);
  setWorkflowInput(workflow, mapping, "negativePrompt", vendor.inputValues.negativePrompt || "");
  setWorkflowInput(workflow, mapping, "width", size.width);
  setWorkflowInput(workflow, mapping, "height", size.height);
  const requestedFrames = Math.max(5, Math.round(config.duration * fps));
  const h3Frames = requestedFrames + ((5 - (requestedFrames % 17)) % 17);
  setWorkflowInput(workflow, mapping, "frames", h3Frames);
  setWorkflowInput(workflow, mapping, "fps", fps);
  setWorkflowInput(workflow, mapping, "seed", Math.floor(Math.random() * 2147483647));

  if (images[0]) setWorkflowInput(workflow, mapping, "firstImage", await uploadImage(images[0].base64, 0), true);
  if (images[1]) setWorkflowInput(workflow, mapping, "lastImage", await uploadImage(images[1].base64, 1), true);

  logger(`[ComfyUI H3] 提交任务：${size.width}x${size.height}, ${config.duration}s, ${fps}fps`);
  const submitted = await axios.post(
    `${cleanBaseUrl()}/prompt`,
    { prompt: workflow, client_id: `toonflow-h3-${Date.now()}` },
    { headers: headers(), proxy: false },
  );
  const promptId = submitted.data?.prompt_id;
  if (!promptId) {
    const detail = submitted.data?.error || submitted.data?.node_errors || submitted.data;
    throw new Error(`ComfyUI 未返回 prompt_id：${JSON.stringify(detail)}`);
  }

  const result = await pollTask(async () => {
    const response = await axios.get(`${cleanBaseUrl()}/history/${encodeURIComponent(promptId)}`, {
      headers: headers(),
      proxy: false,
    });
    const history = response.data?.[promptId];
    if (!history) return { completed: false };
    if (history.status?.status_str === "error") {
      return { completed: true, error: `ComfyUI 执行失败：${JSON.stringify(history.status?.messages || history.status)}` };
    }
    const output = findOutput(history);
    if (!output) {
      if (history.status?.completed) return { completed: true, error: "工作流已完成，但没有找到视频输出；请确认保存节点输出 videos/gifs/images" };
      return { completed: false };
    }
    const query = `filename=${encodeURIComponent(output.filename)}&subfolder=${encodeURIComponent(output.subfolder)}&type=${encodeURIComponent(output.type)}`;
    return { completed: true, data: `${cleanBaseUrl()}/view?${query}` };
  }, 3000, 3600000);

  if (result.error) throw new Error(result.error);
  if (!result.data) throw new Error("ComfyUI H3 任务超时或没有返回视频");
  return result.data;
};

const ttsRequest = async (_config: TTSConfig) => "";

exports.vendor = vendor;
exports.textRequest = textRequest;
exports.imageRequest = imageRequest;
exports.videoRequest = videoRequest;
exports.ttsRequest = ttsRequest;

export {};
