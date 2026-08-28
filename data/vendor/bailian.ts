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
declare const directFetch: (input: any, init?: any) => Promise<any>;
declare const logger: (message: unknown) => void;
declare const exports: Record<string, any>;

const vendor: VendorConfig = {
  id: "bailian",
  version: "2.0",
  name: "Alibaba Bailian",
  author: "Toonflow",
  description: "通过 OpenAI 兼容接口调用阿里云百炼文本模型。API Key 必须与服务地域匹配。",
  inputs: [
    { key: "apiKey", label: "百炼 API Key", type: "password", required: true, placeholder: "sk-..." },
    {
      key: "baseUrl",
      label: "OpenAI 兼容地址",
      type: "url",
      required: true,
      placeholder: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    },
  ],
  inputValues: {
    apiKey: "",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  },
  models: [
    {
      name: "Qwen 3.7 Plus",
      modelName: "qwen3.7-plus",
      type: "text",
      think: false,
    },
  ],
};

const textRequest = (model: TextModel, think: boolean, thinkLevel: 0 | 1 | 2 | 3) => {
  if (!vendor.inputValues.apiKey.trim()) throw new Error("缺少百炼 API Key");
  if (!vendor.inputValues.baseUrl.trim()) throw new Error("缺少百炼 OpenAI 兼容地址");
  const baseURL = vendor.inputValues.baseUrl.replace(/\/+$/, "");
  const apiKey = vendor.inputValues.apiKey.replace(/^Bearer\s+/i, "").trim();
  logger(`[Alibaba Bailian] baseURL=${baseURL}, model=${model.modelName}, think=${think}, thinkLevel=${thinkLevel}`);

  return createOpenAICompatible({
    name: "alibaba-bailian",
    baseURL,
    apiKey,
    fetch: directFetch,
  }).chatModel(model.modelName);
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
