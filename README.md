# **AI Interview Practice Agent 🎤🤖**

## *A Voice-First, Multi-Stage Agentic Interview System Built With Modular Reasoning Pipelines*

This project implements a **full-stack agentic interview framework** designed to simulate real-world interviews using a combination of **adaptive reasoning**, **multi-step decision flows**, **LLM orchestration**, and **voice-driven interaction**.

The system integrates **Speech-to-Text**, **Text-to-Speech**, **conversation-state management**, **stage-based agent planning**, and **LLM-driven decision-making** into a coherent, extensible architecture.

It was built for the *Interview Practice Partner* assignment with a strong focus on **conversation quality**, **agentic behavior**, and **technical robustness**.

---

## High-Level Concept

The solution frames the interviewer as a **stateful autonomous agent** with:

### **1. Memory**

Session-level memory for questions asked, answers given, follow-ups, and stage progression.

### **2. Planning**

A multi-stage interview plan dynamically executed and adjusted per role + difficulty.

### **3. Perception**

Voice → STT → semantic interpretation → agent reasoning.

### **4. Action Generation**

* Primary questions
* Contextual follow-up questions
* Adaptive transitions
* Final evaluation + personalized feedback

### **5. Tool Use**

The agent uses embedded tools:

* `Whisper STT` → to interpret speech
* `gTTS TTS` → to speak
* `LLM ModelClient` → to reason, score, generate content

This converts the interviewer from a static chatbot into a **dynamic, autonomous interviewing agent**.

---

## Core Features

### 🎙 **Voice-First Interaction Layer**

* Browser microphone recording
* Real-time waveform visualizer
* Whisper-based STT pipeline
* gTTS TTS with server-side audio generation
* Automatic record/pause syncing with interviewer speech

---

### **Agentic Interview Orchestrator (AgentManager)**

At the heart of the system is the **AgentManager**, which functions like a miniature agent framework:

#### **🔹 State & Memory**

Tracks:

* stage
* history of Q/A
* follow-ups
* question hashes (to avoid repeats)
* difficulty adjustments
* session timestamps

#### **🔹 Planning Module**

Executes a multi-stage interview plan:

```code
Warmup → Technical → System Design (SE only) → Wrap-up
```

Stages are dynamically advanced using built-in logic and stored memory.

#### **🔹 Reasoning & Generation**

Uses LLMs for:

* question generation
* follow-up decision-making
* scoring & feedback

A **robust JSON extractor** ensures clean parsing even when LLM output is imperfect.

#### **🔹 Action Selection**

The agent decides between:

* Asking follow-up
* Advancing the stage
* Wrapping up
* Generating final feedback

This models a **reactive + deliberative** agent, balancing prompt-driven reasoning with deterministic logic.

---

### **End-of-Interview Evaluation Agent**

The agent generates:

* structured numeric scores
* strengths & weaknesses
* practice plan
* improved rewritten answer

This represents a **post-hoc evaluator agent** analyzing the entire conversation history.

---

### **Modern Interview Interface**

A polished UI featuring:

* Interviewer avatar
* Candidate camera feed
* Animated chat bubbles
* Typing indicators
* Live waveform display
* Smooth animated transitions
* Error-resistant user flow

The frontend is designed to feel like a real interview call.

---

## Architecture Diagram (Conceptual)

```code
                    ┌──────────────────────┐
                    │   Frontend (React)   │
                    │                      │
Candidate Audio →   │  Recorder + STT Req  │
                    │                      │
TTS Playback ←      │ Chat UI + Video UI   │
                    └──────────┬───────────┘
                               │
                               ▼
                   ┌──────────────────────┐
                   │     FastAPI API      │
                   └──────────┬───────────┘
                               │
                               ▼
         ┌──────────────────────────────────────────────┐
         │                   AgentManager                │
         │     (Core Agentic Interview Orchestrator)    │
         ├─────────────────────┬────────────────────────┤
         │ Memory Manager      │ Stage Planner          │
         │ Q/A History         │ Multi-stage FSM        │
         │ Hash Dedup Logic    │ Difficulty Logic       │
         ├─────────────────────┼────────────────────────┤
         │ Reasoning Module    │ Follow-Up Engine       │
         │ LLM Question Gen    │ LLM Decisioning        │
         │ JSON Extraction     │ Move-On Logic          │
         ├─────────────────────┴────────────────────────┤
         │                Feedback Generator             │
         └──────────────────────────────────────────────┘
                               │
                               ▼
                   ┌──────────────────────┐
                   │ Tool Layer           │
                   │  Whisper STT         │
                   │  gTTS TTS            │
                   │  LLM ModelClient     │
                   └──────────────────────┘
```

---

## Project Structure

```code
Interview-AI-Agent/
│
├── backend/
│   ├── app/
│   │   ├── agent_manager.py        # Agentic orchestrator
│   │   ├── model_client.py         # LLM tool wrapper
│   │   ├── stt.py                  # Speech-to-Text tool
│   │   ├── tts.py                  # Text-to-Speech tool
│   │   ├── main.py                 # API routes
│   │   └── data/                   # Session + cache memory
│   ├── requirements.txt
│
├── frontend/
│   ├── src/
│   ├── package.json
│   ├── vite.config.ts
│
└── README.md
```

---

## Installation & Setup

### **Backend (FastAPI)**

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload
```

### **Frontend (React + Vite)**

```bash
cd frontend
npm install
npm run dev
```

---

## Recommended Evaluation Scenarios (Assignment-Aligned)

### ✔ **Confused User**

> “I’m not sure what you’re asking.”
> Tests agent recovery.

### ✔ **Efficient User**

Short crisp responses → fast stage progression.

### ✔ **Chatty User**

Long stories → agent extracts meaning and responds.

### ✔ **Edge Case User**

* Silent input
* Off-topic
* Incorrect domain
  Shows adaptability and robustness.

---

## Design Principles Behind the Framework

### **1. Agentic Behavior Over Pure Prompting**

The system combines:

* deterministic logic
* LLM-based reasoning
* memory
* stage planning

This gives it autonomy instead of being a plain chatbot.

### **2. Modular “Tool Use” Architecture**

Agent uses:

* STT tool
* TTS tool
* LLM reasoning tool

Each tool can be swapped independently.

### **3. Robustness & Fault Tolerance**

* JSON extraction for LLM outputs
* Fallback question banks
* Cache-backed generation
* History-aware follow-ups
* Browser TTS fallback

### **4. Human-Centric Interaction**

* Voice-first
* Adaptive
* Stage-structured
* Non-repetitive questions
* Smooth turn-taking

---

## 🎥 Demo Video

* (Add your demo link here once recorded)
