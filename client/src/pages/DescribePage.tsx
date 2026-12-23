import { useEffect, useRef, useState } from "react";
import { ImagePlus, Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useProviders } from "@/contexts/ProviderContext";
import { ollamaClient } from "@/lib/ollama-client";

const prompts = {
  "Alt text":
    "Write concise alt text for a screen reader. Include essential visible words. Return just the description.",
  Describe:
    "Describe the scene, layout, people and objects in detail. Distinguish visible details from guesses.",
  "Read text":
    "Transcribe the visible text, preserving line breaks. Mark unclear words with [unclear].",
};

export default function DescribePage() {
  const { models, isConnected } = useProviders();
  const [image, setImage] = useState("");
  const [prompt, setPrompt] = useState(prompts["Alt text"]);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const reading = useRef<FileReader | null>(null);
  function cancel() {
    request.current?.abort();
    reading.current?.abort();
  }
  useEffect(() => () => cancel(), []);

  function choose(file?: File) {
    cancel();
    setImage("");
    setResult("");
    setError("");
    setCopied(false);
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 2800000) {
      setError("Choose one JPEG, PNG or WebP under 2.8 MB.");
      return;
    }
    const reader = new FileReader();
    reading.current = reader;
    reader.onerror = () => setError("Could not read that file.");
    reader.onload = () => setImage(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function describe() {
    if (!image || !prompt.trim() || busy || !models.length) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setCopied(false);
    setResult("");
    setError("");
    try {
      const answer = await ollamaClient.chat(
        {
          model: models[0].name,
          messages: [
            {
              role: "user",
              content: prompt.trim(),
              images: [image.split(",")[1]],
            },
          ],
        },
        controller.signal
      );
      if (!controller.signal.aborted) {
        if (!answer.message?.content?.trim())
          throw new Error("No description returned. Try a different question.");
        setResult(answer.message.content);
      }
    } catch (err) {
      if (!controller.signal.aborted)
        setError(
          err instanceof Error ? err.message : "Could not describe this image."
        );
    } finally {
      if (request.current === controller) setBusy(false);
    }
  }

  return (
    <main className="flex-1 min-w-0 overflow-y-auto px-5 py-7 sm:p-9">
      <div className="max-w-3xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">Describe an image</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose a prompt or write your own. The image goes to io when you
            submit and stays out of chat history.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 gap-5">
          <div
            className="relative"
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault();
              if (!busy) choose(e.dataTransfer.files[0]);
            }}
          >
            <input
              ref={upload}
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={e => {
                if (e.target.files?.length) choose(e.target.files[0]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => upload.current?.click()}
              className="flex flex-col gap-3 items-center justify-center w-full min-h-48 h-full p-3 rounded-xl border border-dashed border-muted-foreground/60 bg-card hover:border-primary"
            >
              {image ? (
                <>
                  <img
                    src={image}
                    alt="Selected image"
                    className="max-h-64 object-contain"
                    onError={() => {
                      choose();
                      setError("Choose a readable image.");
                    }}
                  />
                  Replace image
                </>
              ) : (
                <>
                  <ImagePlus className="text-primary" size={32} />
                  Choose or drop an image
                  <span className="text-xs text-muted-foreground">
                    JPEG, PNG or WebP up to 2.8 MB
                  </span>
                </>
              )}
            </button>
            {image && (
              <Button
                disabled={busy}
                className="absolute right-2 top-2"
                variant="secondary"
                size="icon"
                aria-label="Remove image"
                onClick={() => choose()}
              >
                <X />
              </Button>
            )}
          </div>
          <div className="space-y-3">
            <div className="flex gap-2 flex-wrap">
              {Object.entries(prompts).map(([key, value]) => (
                <Button
                  key={key}
                  disabled={busy}
                  size="sm"
                  aria-pressed={prompt === value}
                  variant={prompt === value ? "secondary" : "outline"}
                  onClick={() => setPrompt(value)}
                >
                  {key}
                </Button>
              ))}
            </div>
            <label className="block text-sm font-medium" htmlFor="question">
              What would you like to know?
            </label>
            <textarea
              id="question"
              className="w-full min-h-32 rounded-lg border p-3 bg-card text-base"
              value={prompt}
              disabled={busy}
              maxLength={4000}
              onChange={e => setPrompt(e.target.value)}
            />
            {busy ? (
              <Button variant="outline" onClick={cancel}>
                Stop
              </Button>
            ) : (
              <Button
                onClick={describe}
                disabled={
                  !image || !prompt.trim() || !isConnected || !models.length
                }
              >
                Analyze image
              </Button>
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <section aria-live="polite">
          {busy && <p>Reading the image…</p>}
          {result && (
            <div className="rounded-xl border p-5 space-y-3">
              <p className="whitespace-pre-wrap break-words">{result}</p>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(result);
                    setCopied(true);
                  } catch {
                    setError("Select the text to copy it.");
                  }
                }}
              >
                <Copy />
                {copied ? "Copied" : "Copy description"}
              </Button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
