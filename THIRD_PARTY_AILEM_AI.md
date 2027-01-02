# Ailem AI 2.0 — third-party components

Ailem's local dialogue integration, UI, permission controls and routing are project code. The neural model is a third-party pretrained open-weight model, personalized at inference with prompts; it is not trained from scratch or fine-tuned by Ailem.

- WebLLM 0.2.89, MLC AI: https://github.com/mlc-ai/web-llm/tree/v0.2.89 . Bundled dependency notices accompany the generated worker.
- Pinned WebGPU model executables: https://github.com/mlc-ai/binary-mlc-llm-libs/tree/031aa891fe09882276f106a580f29161fc1968e2 — Apache-2.0, see LICENSES/MLC-Apache-2.0.txt.
- Original Qwen2.5-1.5B-Instruct and Qwen2.5-7B-Instruct are Alibaba Cloud Qwen models distributed under Apache-2.0; model weights are downloaded by consenting users from pinned MLC-AI converted model repositories, not redistributed by this repository.
  - https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct
  - https://huggingface.co/Qwen/Qwen2.5-7B-Instruct
  - https://huggingface.co/mlc-ai/Qwen2.5-1.5B-Instruct-q4f32_1-MLC
  - https://huggingface.co/mlc-ai/Qwen2.5-7B-Instruct-q4f32_1-MLC
- Exact model revisions and binary commit: ailem-llm/models.json. Generated asset hashes: ailem-llm/build-manifest.json.
