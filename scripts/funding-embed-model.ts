import {resolve} from "node:path";
import {embeddingModelId,embeddingRevision} from "../lib/funding-hybrid";
import {loadFundingEmbedder} from "./funding-operator/model.mjs";

export function createFundingEmbedder(){
 return loadFundingEmbedder({model:embeddingModelId,revision:embeddingRevision,cacheDir:resolve(".radar/model-cache")});
}
