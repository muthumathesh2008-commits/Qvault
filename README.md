# Qvault

**Chat with your own documents. Privately. Entirely on your phone.**

Qvault is an offline-first Android app, built with Flutter, that lets you ask questions about your PDFs and images and get answers from an AI model running **on the device itself**. There is no cloud, no account and no internet connection needed. Your documents never leave your phone.


## Table of contents

- [Why Qvault](#why-qvault)
- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Privacy and security](#privacy-and-security)
- [Getting started](#getting-started)
- [Usage](#usage)
- [Testing](#testing)
- [Limitations](#limitations)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)
- [Author](#author)

---

## Why Qvault

Most "chat with your PDF" tools upload your files to a server. That's a problem when the documents are personal or sensitive: ID proofs, medical reports, contracts, bank statements, college records.

Qvault takes the opposite approach. The language model, the text extraction and the search all run locally, so you get the convenience of asking questions in plain language without giving your documents to anyone.

## Features

- **Fully offline.** The app makes zero network calls at runtime.
- **On-device LLM.** Answers come from Gemma, running locally through MediaPipe.
- **Works with PDFs and images.** On-device OCR reads text from scanned pages and photos.
- **Local RAG pipeline.** Documents are split into chunks, embedded, and searched locally so the model answers from your content instead of guessing.
- **Source attribution.** Every answer shows which document it came from, so you can check it.
- **Multi-document disambiguation.** If your question could match several documents, Qvault asks which one you mean instead of mixing them up.
- **Encrypted at rest.** All stored data is encrypted on the device.

## How it works


**1. Ingestion.** When you add a file, Qvault pulls out its text. Scanned pages and photos go through on-device OCR. The text is split into chunks, each chunk is turned into an embedding, and everything is saved in an encrypted local store.

**2. Retrieval.** When you ask a question, it is embedded the same way and compared against the stored chunks to find the most relevant passages.

**3. Disambiguation.** If the best matches come from different documents, the app asks you to pick one. This prevents answers that blend facts from unrelated files.

**4. Generation.** The retrieved passages are placed in the prompt and the local Gemma model writes the answer. The answer is shown together with the document it was drawn from.

Nothing in this flow touches the network.

## Tech stack

| Area | Technology |
|---|---|
| App framework | Flutter (Android) |
| On-device LLM | Gemma, run through MediaPipe |
| Text extraction | PDF parsing + on-device OCR |
| Retrieval | Chunking, embeddings and local vector search |
| Storage | Encrypted local storage |


## Privacy and security

- **No network at runtime.** The app does not send documents, questions or answers anywhere.
- **Encryption at rest.** Stored documents, chunks and embeddings are encrypted on the device.
- **Local model.** Inference happens on your phone, so prompts and answers are never exposed to a third party.

**Note on the model download:** the model files need to be on the device before the app can run offline. See [Getting started](#getting-started).

## Getting started

### Prerequisites

- [Flutter SDK](https://docs.flutter.dev/get-started/install) (stable channel)
- Android Studio or the Android SDK command-line tools
- An Android device (a physical phone is recommended, since on-device LLMs are heavy for emulators)
- Enough free storage for the model files

<!-- TODO: state the minimum Android version and recommended RAM. -->

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/muthumathesh2008-commits/Qvault.git
cd Qvault

# 2. Go to the Flutter app folder
cd <path-to-flutter-app>   # TODO: replace with the actual folder

# 3. Install dependencies
flutter pub get

# 4. Run on a connected device
flutter run
```

### Build a release APK

```bash
flutter build apk --release
```

## Usage

1. Open Qvault and add one or more PDFs or images.
2. Wait for the documents to finish processing (text extraction, chunking and embedding happen on the device).
3. Type a question about your documents.
4. If the question matches several documents, choose the one you meant.
5. Read the answer and check the source shown with it.

## Testing

Qvault was tested on a set of documents of different lengths and types, including multi-page PDFs and image-based documents, to check text extraction, retrieval quality, source attribution and the multi-document prompt.

## Limitations

- Answer quality and speed depend on the phone, because the model runs locally.
- OCR accuracy depends on image quality, so blurry or low-light photos may give poor results.
- A small on-device model can still make mistakes, so use the source attribution to verify important answers.
- Currently built for Android only.

## Roadmap

- [ ] Support for more file types
- [ ] Faster responses on lower-end devices
- [ ] Better handling of tables and handwriting
- [ ] iOS support

<!-- Edit this list to match your real plans. -->

## Contributing

Contributions, issues and feature ideas are welcome. Open an issue to discuss what you would like to change, then submit a pull request.

## Author

**Muthu Mathesh M**
B.E. CSE (Cyber Security), Chennai Institute of Technology

- GitHub: [muthumathesh2008-commits](https://github.com/muthumathesh2008-commits)
- LinkedIn: [muthumathesh-m](https://www.linkedin.com/in/muthumathesh-m)
