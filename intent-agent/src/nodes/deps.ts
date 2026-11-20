import type { Config } from "../config";
import type { ChatModel } from "../llm";

/** Dependencies shared by the three LLM nodes. */
export interface NodeDeps {
  model: ChatModel;
  config: Config;
}
