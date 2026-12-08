#!/usr/bin/env python3
"""
SigLIP2 Open-Vocabulary Crop Classifier for mirage-viewer.

Takes Mirage 51.3M's class-agnostic object bounding boxes + raw JPEG frame,
applies IoU deduplication, batches the object crops + full scene through
`siglip2-base-patch32-256` (FP16 ONNX preferred; INT8 fallback), and scores
each crop against any custom text watch list using calibrated SigLIP2
independent similarity probabilities.
"""

from __future__ import annotations

import io
import math
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Sequence, Tuple

import numpy as np
import onnxruntime as ort
from PIL import Image
from tokenizers import Tokenizer

# Exact calibrated logit_scale and logit_bias from google/siglip2-base-patch32-256/model.safetensors
SIGLIP2_LOGIT_SCALE = math.exp(4.717002868652344)  # 111.83265...
SIGLIP2_LOGIT_BIAS = -16.766876220703125
SIGLIP2_IMG_SIZE = 256
# Calibrated cosine->[0,1] display score for FP16 SigLIP2-base-patch32-256:
# True positives land at cos ~0.084..0.17 (55%..99%); negatives land at cos ~0.02..0.065 (4%..31%).
SIGLIP2_CAL_CENTER = 0.080
SIGLIP2_CAL_SLOPE = 52.0
PROMPT_TEMPLATES = (
    "this is a photo of a {}.",
    "a photo of a {}.",
    "a close-up photo of {}.",
)


def _sigmoid(x: np.ndarray) -> np.ndarray:
    x_clip = np.clip(x, -40.0, 40.0)
    return 1.0 / (1.0 + np.exp(-x_clip))


def _l2_normalize(x: np.ndarray) -> np.ndarray:
    norm = np.linalg.norm(x, axis=-1, keepdims=True)
    return x / np.maximum(norm, 1e-12)


def _bbox_iou(a: Sequence[float], b: Sequence[float]) -> float:
    ix0 = max(float(a[0]), float(b[0]))
    iy0 = max(float(a[1]), float(b[1]))
    ix1 = min(float(a[2]), float(b[2]))
    iy1 = min(float(a[3]), float(b[3]))
    iw = max(0.0, ix1 - ix0)
    ih = max(0.0, iy1 - iy0)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, float(a[2]) - float(a[0])) * max(0.0, float(a[3]) - float(a[1]))
    area_b = max(0.0, float(b[2]) - float(b[0])) * max(0.0, float(b[3]) - float(b[1]))
    denom = area_a + area_b - inter
    return inter / denom if denom > 1e-6 else 0.0


def _box_area(a: Sequence[float]) -> float:
    return max(0.0, float(a[2]) - float(a[0])) * max(0.0, float(a[3]) - float(a[1]))


def _containment_ratio(inner: Sequence[float], outer: Sequence[float]) -> float:
    """Fraction of `inner`'s area that lies inside `outer`."""
    ia = _box_area(inner)
    if ia <= 1e-6:
        return 0.0
    ix0 = max(float(inner[0]), float(outer[0]))
    iy0 = max(float(inner[1]), float(outer[1]))
    ix1 = min(float(inner[2]), float(outer[2]))
    iy1 = min(float(inner[3]), float(outer[3]))
    inter = max(0.0, ix1 - ix0) * max(0.0, iy1 - iy0)
    return inter / ia


def _dedup_same_label_contained(objects: List[Dict[str, Any]], contain_thr: float = 0.70) -> List[Dict[str, Any]]:
    """If a larger outer box gets the same label as a tighter higher-confidence inner box, drop the outer box."""
    drop = set()
    n = len(objects)
    for i in range(n):
        li = (objects[i].get("label") or "").strip().lower()
        if not li:
            continue
        ai = _box_area(objects[i]["bbox"])
        si = float(objects[i].get("score", 0.0))
        for j in range(n):
            if i == j or j in drop or i in drop:
                continue
            lj = (objects[j].get("label") or "").strip().lower()
            if li != lj:
                continue
            aj = _box_area(objects[j]["bbox"])
            sj = float(objects[j].get("score", 0.0))
            # If box i is tightly inside larger box j (or strongly overlaps it), drop the looser outer box j
            if aj > ai * 1.15 and _containment_ratio(objects[i]["bbox"], objects[j]["bbox"]) >= contain_thr:
                if si >= sj * 0.75:
                    drop.add(j)
    return [o for idx, o in enumerate(objects) if idx not in drop]


def _dedup_objects_nms(objects: List[Dict[str, Any]], iou_thr: float = 0.65) -> List[Dict[str, Any]]:
    """Suppress heavily overlapping duplicate Mirage proposals while preserving highest-scoring box."""
    if len(objects) <= 1:
        return objects
    ordered = sorted(objects, key=lambda o: float(o.get("score", 0.0)), reverse=True)
    kept: List[Dict[str, Any]] = []
    for obj in ordered:
        bb = obj.get("bbox")
        if not isinstance(bb, list) or len(bb) < 4:
            continue
        if any(_bbox_iou(bb, k["bbox"]) > iou_thr for k in kept):
            continue
        kept.append(obj)
    return kept


class Siglip2Classifier:
    def __init__(self, model_dir: Path, threads: int = 12) -> None:
        self.model_dir = Path(model_dir)
        tok_path = self.model_dir / "tokenizer.json"

        # Prefer FP16 ONNX (exact accuracy, zero dynamic-INT8 cosine collapse); fall back to INT8 if absent
        if (self.model_dir / "vision_model_fp16.onnx").is_file() and (self.model_dir / "text_model_fp16.onnx").is_file():
            vision_path = self.model_dir / "vision_model_fp16.onnx"
            text_path = self.model_dir / "text_model_fp16.onnx"
            self.model_name = "siglip2-base-patch32-256-fp16"
        else:
            vision_path = self.model_dir / "vision_model_int8.onnx"
            text_path = self.model_dir / "text_model_int8.onnx"
            self.model_name = "siglip2-base-patch32-256-int8"

        for p in (vision_path, text_path, tok_path):
            if not p.is_file():
                raise FileNotFoundError(f"Missing SigLIP2 artifact: {p}")

        so = ort.SessionOptions()
        so.intra_op_num_threads = threads
        so.inter_op_num_threads = 1
        so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

        providers = ["CPUExecutionProvider"]
        self.vision_sess = ort.InferenceSession(str(vision_path), sess_options=so, providers=providers)
        self.text_sess = ort.InferenceSession(str(text_path), sess_options=so, providers=providers)
        self.tokenizer = Tokenizer.from_file(str(tok_path))

        vin = self.vision_sess.get_inputs()[0]
        self.vision_in = vin.name
        self.vision_dtype = np.float16 if "float16" in vin.type else np.float32
        self.vision_out = self._pick_pooler_output(self.vision_sess)

        self.text_in = self.text_sess.get_inputs()[0].name
        self.text_out = self._pick_pooler_output(self.text_sess)

        self._lock = threading.Lock()
        self._text_cache: Dict[str, np.ndarray] = {}

    @staticmethod
    def _pick_pooler_output(sess: ort.InferenceSession) -> str:
        names = [o.name for o in sess.get_outputs()]
        for pref in ("pooler_output", "image_embeds", "text_embeds"):
            if pref in names:
                return pref
        return names[-1]

    def _tokenize_templates(self, label: str) -> List[List[int]]:
        lbl = label.strip().lower()
        return [
            self.tokenizer.encode(tmpl.format(lbl), add_special_tokens=True).ids
            for tmpl in PROMPT_TEMPLATES
        ]

    def encode_labels(self, labels: Sequence[str]) -> Tuple[List[str], np.ndarray]:
        clean = [s.strip() for s in labels if s and s.strip()]
        seen = set()
        uniq: List[str] = []
        for lbl in clean:
            k = lbl.lower()
            if k not in seen:
                seen.add(k)
                uniq.append(lbl)
        if not uniq:
            return [], np.zeros((0, 768), dtype=np.float32)

        missing = [lbl for lbl in uniq if lbl.lower() not in self._text_cache]
        if missing:
            with self._lock:
                missing2 = [lbl for lbl in missing if lbl.lower() not in self._text_cache]
                if missing2:
                    all_ids: List[List[int]] = []
                    for lbl in missing2:
                        all_ids.extend(self._tokenize_templates(lbl))
                    ids_arr = np.asarray(all_ids, dtype=np.int64)
                    out = self.text_sess.run([self.text_out], {self.text_in: ids_arr})[0]
                    embs = _l2_normalize(out.astype(np.float32))
                    n_t = len(PROMPT_TEMPLATES)
                    for i, lbl in enumerate(missing2):
                        avg = embs[i * n_t : (i + 1) * n_t].mean(axis=0)
                        avg = avg / max(float(np.linalg.norm(avg)), 1e-12)
                        self._text_cache[lbl.lower()] = avg.astype(np.float32)
                    if len(self._text_cache) > 512:
                        for k in list(self._text_cache.keys())[:128]:
                            self._text_cache.pop(k, None)

        mat = np.stack([self._text_cache[lbl.lower()] for lbl in uniq], axis=0)
        return uniq, mat

    @staticmethod
    def _prep_crop(img: Image.Image) -> np.ndarray:
        resized = img.resize((SIGLIP2_IMG_SIZE, SIGLIP2_IMG_SIZE), Image.Resampling.BILINEAR)
        arr = np.asarray(resized, dtype=np.float32)
        arr = arr * (1.0 / 127.5) - 1.0
        return np.transpose(arr, (2, 0, 1))

    def classify_vision_result(
        self,
        jpeg_bytes: bytes,
        vision_obj: Dict[str, Any],
        labels: Sequence[str],
        threshold: float = 0.50,
        filter_only: bool = False,
        max_crops: int = 10,
        include_scene: bool = True,
    ) -> Dict[str, Any]:
        """Deduplicate Mirage boxes and annotate with open-vocabulary SigLIP2 labels + scene tags."""
        t0 = time.perf_counter()
        uniq_labels, txt_embs = self.encode_labels(labels)
        if not uniq_labels:
            return vision_obj

        img = Image.open(io.BytesIO(jpeg_bytes)).convert("RGB")
        w, h = img.size

        raw_objects = vision_obj.get("objects")
        if not isinstance(raw_objects, list):
            raw_objects = []
        objects = _dedup_objects_nms(raw_objects, iou_thr=0.65)
        vision_obj["objects"] = objects

        crops: List[np.ndarray] = []
        crop_obj_indices: List[int] = []

        if include_scene:
            crops.append(self._prep_crop(img))

        for idx, obj in enumerate(objects[:max_crops]):
            bbox = obj.get("bbox")
            if not isinstance(bbox, list) or len(bbox) < 4:
                continue
            x0 = max(0.0, min(1000.0, float(bbox[0]))) / 1000.0 * w
            y0 = max(0.0, min(1000.0, float(bbox[1]))) / 1000.0 * h
            x1 = max(0.0, min(1000.0, float(bbox[2]))) / 1000.0 * w
            y1 = max(0.0, min(1000.0, float(bbox[3]))) / 1000.0 * h
            bw = max(4.0, x1 - x0)
            bh = max(4.0, y1 - y0)
            # 10% context margin improves zero-shot recognition of tight Mirage crops
            pad_x = bw * 0.10
            pad_y = bh * 0.10
            cx0 = int(max(0, math.floor(x0 - pad_x)))
            cy0 = int(max(0, math.floor(y0 - pad_y)))
            cx1 = int(min(w, math.ceil(x1 + pad_x)))
            cy1 = int(min(h, math.ceil(y1 + pad_y)))
            if cx1 - cx0 < 4 or cy1 - cy0 < 4:
                continue
            crops.append(self._prep_crop(img.crop((cx0, cy0, cx1, cy1))))
            crop_obj_indices.append(idx)

        if crops:
            batch = np.stack(crops, axis=0).astype(self.vision_dtype)
            with self._lock:
                vout = self.vision_sess.run([self.vision_out], {self.vision_in: batch})[0]
            img_embs = _l2_normalize(vout.astype(np.float32))
            cos = img_embs @ txt_embs.T
            probs = _sigmoid((cos - SIGLIP2_CAL_CENTER) * SIGLIP2_CAL_SLOPE)
            raw_probs = _sigmoid(cos * SIGLIP2_LOGIT_SCALE + SIGLIP2_LOGIT_BIAS)

            offset = 0
            if include_scene:
                scene_p = probs[0]
                order = np.argsort(-scene_p)
                scene_tags = []
                for li in order[:5]:
                    sc = float(scene_p[li])
                    if sc >= threshold:
                        scene_tags.append({"label": uniq_labels[li], "score": round(sc, 4)})
                vision_obj["scene_labels"] = scene_tags
                offset = 1

            for ci, obj_idx in enumerate(crop_obj_indices):
                p = probs[offset + ci]
                rp = raw_probs[offset + ci]
                best_i = int(np.argmax(p))
                best_sc = float(p[best_i])
                obj = objects[obj_idx]
                if best_sc >= threshold:
                    obj["label"] = uniq_labels[best_i]
                    obj["label_score"] = round(best_sc, 4)
                    obj["raw_siglip_score"] = round(float(rp[best_i]), 4)
                    obj["matched"] = True
                else:
                    obj["label"] = ""
                    obj["label_score"] = round(best_sc, 4)
                    obj["matched"] = False

            if filter_only:
                objects = [o for o in objects if o.get("matched")]
            vision_obj["objects"] = _dedup_same_label_contained(objects, contain_thr=0.70)

        classify_ms = (time.perf_counter() - t0) * 1000.0
        timing = vision_obj.get("timing")
        if isinstance(timing, dict):
            timing["classify_ms"] = round(classify_ms, 3)
        vision_obj["classifier"] = self.model_name
        return vision_obj
