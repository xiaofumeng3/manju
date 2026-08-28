interface TextModel {
  name: string;
  modelName: string;
  type: "text";
  think: boolean;
}

interface VendorConfig {
  id: string;
  version: string;
  name: string;
  author: string;
  description?: string;
  inputs: { key: string; label: string; type: "text" | "password" | "url"; required: boolean; placeholder?: string }[];
  inputValues: Record<string, string>;
  models: TextModel[];
}

declare const createOpenAICompatible: any;
declare const logger: (message: unknown) => void;
declare const exports: Record<string, any>;

const vendor: VendorConfig = {
  id: "qwen14b",
  version: "2.0",
  name: "Qwen 14B Local",
  author: "Toonflow",
  description: "通过独立的 OpenAI 兼容服务调用本地 Qwen 14B 文本模型。",
  inputs: [
    { key: "baseUrl", label: "Qwen 服务地址", type: "url", required: true, placeholder: "http://127.0.0.1:8000/v1" },
    { key: "modelName", label: "服务端模型名称", type: "text", required: false, placeholder: "qwen-14b" },
    { key: "apiKey", label: "API Key（可选）", type: "password", required: false, placeholder: "本地服务未认证时留空" },
  ],
  inputValues: {
    baseUrl: "http://127.0.0.1:8000/v1",
    modelName: "qwen-14b",
    apiKey: "",
  },
  models: [
    {
      name: "Qwen 14B Local",
      modelName: "qwen-14b-local",
      type: "text",
      think: false,
    },
  ],
};

const textRequest = (_model: TextModel, think: boolean, thinkLevel: 0 | 1 | 2 | 3) => {
  if (!vendor.inputValues.baseUrl) throw new Error("缺少 Qwen 服务地址");
  const baseURL = vendor.inputValues.baseUrl.replace(/\/+$/, "");
  const modelName = vendor.inputValues.modelName.trim() || "qwen-14b";
  const apiKey = vendor.inputValues.apiKey.trim() || "local-no-key";
  logger(`[Qwen 14B Local] baseURL=${baseURL}, model=${modelName}, think=${think}, thinkLevel=${thinkLevel}`);

  return createOpenAICompatible({
    name: "qwen14b-local",
    baseURL,
    apiKey,
  }).chatModel(modelName);
};

const imageRequest = async () => "";
const videoRequest = async () => "";
const ttsRequest = async () => "";

exports.vendor = vendor;
exports.textRequest = textRequest;
exports.imageRequest = imageRequest;
exports.videoRequest = videoRequest;
exports.ttsRequest = ttsRequest;

export {};
