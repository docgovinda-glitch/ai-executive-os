# Your own local model for AI Executive OS (8 GB GPU)

Make the assistant run on **your own fine-tuned model**, fully offline:

1. **Generate the dataset** from the app's exact agent protocol (JSON tool calls + executive answers)
2. **Fine-tune** Qwen2.5-3B-Instruct with QLoRA — fits in 8 GB VRAM
3. **Export to GGUF**, quantized to 4-bit (~2 GB file)
4. **Import into Ollama** and select it in the app (provider: Ollama)

## 1. Generate the dataset

From the repo root:

```bash
cd apps/desktop
npx tsx ../../model-training/generate.ts --count 2000 --out ../../model-training/dataset.jsonl
```

The generator produces chat samples in the app's own tool-calling JSON format
(`{"thought", "tool", "args", "final"}`) covering every built-in tool, plus
plain executive answers. Deterministic via `--seed`.

## 2. Train (8 GB GPU)

```bash
cd model-training
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python train.py --dataset dataset.jsonl --output ./out
```

- ~6 GB peak VRAM, batch 2 × grad-accum 4, LoRA rank 16, 4-bit NF4 base
- ~20–40 minutes for 2k samples on a typical 8 GB card (RTX 3060/4060 class)
- Swap the base model via `AEOS_BASE_MODEL` env var (e.g. `Qwen/Qwen2.5-1.5B-Instruct` for even faster training)

## 3. Export to GGUF and quantize

```bash
git clone --depth 1 https://github.com/ggerganov/llama.cpp
cd llama.cpp
pip install -r requirements.txt

# merge adapter into the base model first
python convert_lora_to_gguf.py --base ../Qwen2.5-3B-Instruct --lora ../out/adapter --out ../lora-gguf

# download the base GGUF (Q4_K_M) from the model's Hugging Face page, then
python llama-quantize --lora lora-gguf/LORA.gguf --llama-base Qwen2.5-3B-Instruct-Q4_K_M.gguf out/aeos-executive.gguf
```

(Or simply merge the adapter in Python with `peft.PeoModel.merge_and_unload()`
and use `llama.cpp`'s `convert_hf_to_gguf.py`.)

## 4. Import into Ollama

```bash
cat > Modelfile <<'EOF'
FROM ./aeos-executive.gguf
PARAMETER temperature 0.2
PARAMETER num_ctx 8192
SYSTEM "You are AI Executive OS, a local-first executive assistant. Respond with ONLY a single JSON object: { \"thought\": \"...\", \"tool\": null, \"args\": {}, \"final\": \"...\" }"
EOF
ollama create aeos-executive -f Modelfile
ollama run aeos-executive "Draft a one-line update on Q3 revenue."
```

## 5. Use it in the app

Settings → Provider: **Ollama** → Model: **aeos-executive**.
Everything (file tools, shell, search, knowledge, goals) now runs on your own
model, fully offline, zero API cost.

## Notes

- The app's JSON protocol (not native function calling) is deliberately what
  the dataset teaches — it works with any model, including this one, with
  `nativeTools` disabled for Ollama.
- Dataset quality beats size: 1–5k well-formed samples is the sweet spot for
  protocol-following behavior. You can also append your own real
  conversations (exported from the app) to the JSONL before training.
- Re-run training any time; keep the dataset generator's seed fixed for
  reproducibility.
