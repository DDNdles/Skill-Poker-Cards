import type { AIPlayPolicy } from "./index.js";
import type { CharacterId } from "../types.js";

const strongPolicy: AIPlayPolicy = {
  version: 1,
  temperature: 12,
  weights: [
    0.09429561,
    -0.01995407,
    0.128117,
    -0.04960549,
    -0.02809434,
    0.10350991,
    -0.05988853,
    -0.00569692,
    0.04920498,
  ],
};

export const CHARACTER_AI_POLICIES: Readonly<Record<CharacterId, AIPlayPolicy>> = {
  lahire: strongPolicy,
  caesar: strongPolicy,
  s_k_david: strongPolicy,
  h_k_charles: strongPolicy,
  c_k_alexandre: strongPolicy,
  s_q_pallas: strongPolicy,
  h_q_judith: strongPolicy,
  d_q_rachel: strongPolicy,
  c_q_argine: strongPolicy,
  s_j_ogier: strongPolicy,
  d_j_hector: strongPolicy,
  c_j_lancelot: strongPolicy,
  joker_red: strongPolicy,
  joker_black: strongPolicy,
};
