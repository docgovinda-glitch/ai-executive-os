"""
QLoRA fine-tune of Qwen2.5-3B-Instruct on the AI Executive OS agent protocol.

Designed for a single 8 GB GPU:
  - 4-bit quantized base model (bitsandbytes)
  - LoRA rank 16 adapters (~0.1% of parameters trained)
  - Sequence length 2048, batch size 2 with gradient accumulation
  - Roughly 20-40 minutes for 2k samples, ~6 GB peak VRAM

Usage:
  pip install -r requirements.txt
  python train.py --dataset dataset.jsonl --output ./out

After training, export to GGUF and import into Ollama (see README.md),
then pick the model in AI Executive OS settings (provider: Ollama).
"""

import argparse
import json
import math
import os

import torch
from datasets import Dataset
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    BitsAndBytesConfig,
    TrainingArguments,
    Trainer,
    DataCollatorForSeq2Seq,
)

BASE_MODEL = os.environ.get("AEOS_BASE_MODEL", "Qwen/Qwen2.5-3B-Instruct")


def load_dataset(path: str) -> Dataset:
    rows = []
    with open(path, "r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return Dataset.from_list(rows)


def build_examples(dataset: Dataset, tokenizer, max_length: int):
    def to_features(row):
        messages = row["messages"]
        prompt_messages = []
        completion = ""
        for message in messages:
            if message["role"] == "assistant" and not completion:
                completion = message["content"]
                break
            prompt_messages.append(message)
        if not completion:
            return {"input_ids": [], "labels": []}
        prompt_text = tokenizer.apply_chat_template(
            prompt_messages, tokenize=False, add_generation_prompt=True
        )
        prompt_ids = tokenizer(prompt_text, add_special_tokens=False)["input_ids"]
        completion_ids = tokenizer(completion, add_special_tokens=False)["input_ids"]
        input_ids = prompt_ids + completion_ids
        labels = [-100] * len(prompt_ids) + completion_ids
        input_ids = input_ids[:max_length]
        labels = labels[:max_length]
        return {"input_ids": input_ids, "labels": labels}

    return dataset.map(
        to_features,
        remove_columns=dataset.column_names,
        desc="tokenizing",
        num_proc=2,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="QLoRA fine-tune for AI Executive OS")
    parser.add_argument("--dataset", default="dataset.jsonl")
    parser.add_argument("--output", default="./out")
    parser.add_argument("--epochs", type=float, default=3.0)
    parser.add_argument("--max-length", type=int, default=2048)
    parser.add_argument("--lora-rank", type=int, default=16)
    args = parser.parse_args()

    quant_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.bfloat16,
        bnb_4bit_use_double_quant=True,
    )

    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL)
    model = AutoModelForCausalLM.from_pretrained(
        BASE_MODEL,
        quantization_config=quant_config,
        device_map="auto",
        torch_dtype=torch.bfloat16,
    )
    model = prepare_model_for_kbit_training(model)

    lora = LoraConfig(
        r=args.lora_rank,
        lora_alpha=args.lora_rank * 2,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )
    model = get_peft_model(model, lora)
    model.print_trainable_parameters()

    dataset = load_dataset(args.dataset)
    dataset = build_examples(dataset, tokenizer, args.max_length)

    steps_per_epoch = max(1, math.ceil(len(dataset) / 8))
    total_steps = int(steps_per_epoch * args.epochs)

    training_args = TrainingArguments(
        output_dir=args.output,
        num_train_epochs=args.epochs,
        per_device_train_batch_size=2,
        gradient_accumulation_steps=4,
        gradient_checkpointing=True,
        optim="paged_adamw_8bit",
        learning_rate=2e-4,
        lr_scheduler_type="cosine",
        warmup_ratio=0.03,
        logging_steps=10,
        save_strategy="steps",
        save_steps=max(50, total_steps // 4),
        save_total_limit=2,
        bf16=True,
        report_to=[],
        seed=42,
    )

    data_collator = DataCollatorForSeq2Seq(tokenizer=tokenizer, model=model, padding=True)

    trainer = Trainer(
        model=model,
        args=training_args,
        train_dataset=dataset,
        data_collator=data_collator,
    )
    trainer.train()
    model.save_pretrained(os.path.join(args.output, "adapter"))
    tokenizer.save_pretrained(os.path.join(args.output, "adapter"))
    print(f"Training complete. Adapter saved to {os.path.join(args.output, 'adapter')}")


if __name__ == "__main__":
    main()
