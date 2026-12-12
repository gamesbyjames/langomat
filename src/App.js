import React, {
  useEffect,
  useState,
  useMemo,
  useCallback,
} from "react";
import "./App.css";

// ──────────── ElevenLabs API configuration ──────────── //
const API_KEY_STORAGE_KEY = "elevenLabsApiKey_v1"; // consistent LS key
let ELEVEN_LABS_API_KEY = localStorage.getItem(API_KEY_STORAGE_KEY) || ""; // load once

const ELEVEN_LABS_BASE_URL = "https://api.elevenlabs.io/v1";
const VOICE_IDS = {
  // Core voices
  "de-DE": "EXAVITQu4vr4xnSDxMaL",
  "tr-TR": "pNInz6obpgDQGcFmaJgB",
  "fr-FR": "ErXwobaYiN019PkySvjV",
  "pt-PT": "ErXwobaYiN019PkySvjV",
  "it-IT": "ThT5KcBeYPX3keUQqHPh",
  "en-US": "21m00Tcm4TlvDq8ikWAM",
  "es-ES": "ThT5KcBeYPX3keUQqHPh",
  "el-GR": "ThT5KcBeYPX3keUQqHPh",
  // Extra voices
  "ru-RU": "ymDCYd8puC7gYjxIamPt",
  "hi-IN": "Ag50Eld5oCoZVliw70iY",
  "ar-AR": "EXAVITQu4vr4xnSDxMaL",
  // New languages (share neutral voice placeholders)
  "fa-IR": "EXAVITQu4vr4xnSDxMaL",
  "ja-JP": "EXAVITQu4vr4xnSDxMaL",
};

const LANGUAGE_NAMES = {
  "de-DE": "German",
  "tr-TR": "Turkish",
  "fr-FR": "French",
  "es-ES": "Spanish",
  "pt-PT": "Portuguese",
  "it-IT": "Italian",
  "el-GR": "Greek",
  "en-US": "English",
  "ru-RU": "Russian",
  "hi-IN": "Hindi",
  "ar-AR": "Arabic",
  "fa-IR": "Farsi",
  "ja-JP": "Japanese",
};

// Languages whose writing system may need a hint / transliteration
const HINT_LANGS = ["el-GR", "ru-RU", "ja-JP", "fa-IR", "hi-IN", "ar-AR"];

// ──────────── helpers ──────────── //
const shuffleArray = (arr) => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

async function loadPhrasesFromFile(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Fetch error ${res.status}`);
    const txt = await res.text();
    return parsePhrases(txt);
  } catch (e) {
    console.error("loadPhrasesFromFile", e);
    return {
      Demo: [
        {
          words: ["Error"],
          translation: "Could not load phrases",
          hint: null,
          audioCache: {},
        },
      ],
    };
  }
}

function parsePhrases(text) {
  const sections = {};
  let current = null;
  text.split("\n").forEach((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith("//")) return;
    if (line.startsWith("#")) {
      current = line.replace(/^#/, "").replace(/:\s*$/, "").trim();
      if (!sections[current]) sections[current] = [];
      return;
    }
    if (!current) return;
    const bar = line.split("|");
    if (bar.length < 2) return;
    const foreign = bar[0].trim();
    const right = bar.slice(1).join("|").trim();
    let translation = right;
    let hint = null;
    const idx = right.indexOf(":");
    if (idx !== -1) {
      translation = right.slice(0, idx).trim();
      hint = right.slice(idx + 1).trim();
    }
    sections[current].push({
      words: foreign.split(/\s+/).filter(Boolean),
      translation,
      hint,
      audioCache: {},
    });
  });
  return sections;
}

// ──────────── TTS helpers ──────────── //
async function generateSpeech(text, lang = "de-DE", speed = 1.0) {
  if (!ELEVEN_LABS_API_KEY) return null;
  const voiceId = VOICE_IDS[lang] || VOICE_IDS["de-DE"];
  // ElevenLabs accepts speeds from 0.7x through 1.2x.
  const elevenLabsSpeed = Math.min(1.2, Math.max(0.7, speed));
  
  // Add validation to prevent using invalid voice IDs
  if (!voiceId || voiceId === "undefined") {
    console.warn(`No valid voice ID for language ${lang}, skipping TTS`);
    return null;
  }
  
  try {
    const res = await fetch(`${ELEVEN_LABS_BASE_URL}/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": ELEVEN_LABS_API_KEY,
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
        voice_settings: {
            stability: 0.4,
            similarity_boost: 0.8,
            speed: elevenLabsSpeed,
          },
      }),
    });
    if (!res.ok) {
      const details = await res.text();
      console.error("ElevenLabs TTS Error", res.status, details);
      return null;
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch (err) {
    console.error("generateSpeech", err);
    return null;
  }
}

function fallbackSpeak(text, lang = "de-DE", rate = 0.85) {
  return new Promise((resolve, reject) => {
    if (!window.speechSynthesis) return reject(new Error("SpeechSynthesis not supported"));
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = rate;
    utter.onend = resolve;
    utter.onerror = reject;
    window.speechSynthesis.speak(utter);
  });
}

async function speak(text, lang = "de-DE", cachedUrl = null, speed = 1.0) {
  try {
    let url = cachedUrl;
    if (!url && ELEVEN_LABS_API_KEY) url = await generateSpeech(text, lang, speed);
    if (url) {
      const audio = new Audio(url);
      audio.playbackRate = speed;
      await audio.play();
      return url;
    }
    await fallbackSpeak(text, lang, speed * 0.85);
    return null;
  } catch (err) {
    console.error("speak", err);
    return null;
  }
}

// ──────────── UI components ──────────── //
const LoadingOverlay = ({ isLoading, message }) =>
  !isLoading ? null : (
    <div className="loading-overlay">
      <div className="loading-spinner"></div>
      <p style={{ fontSize: '1.1rem', fontWeight: 600 }}>{message}</p>
    </div>
  );

function WordTile({ word, hidden, isCorrect, onClick }) {
  const [pos] = useState({
    top: Math.random() * 70 + 5,
    left: Math.random() * 70 + 5,
  });
  if (hidden) return null;
  return (
    <div
      style={{ top: `${pos.top}%`, left: `${pos.left}%` }}
      className={`word-tile ${
        isCorrect === true ? "correct" : isCorrect === false ? "incorrect" : ""
      }`}
      onClick={() => onClick(word)}
    >
      {word}
    </div>
  );
}

// ──────────── Main App ──────────── //
export default function App() {
  /* ---------- state ---------- */
  const [mode, setMode] = useState(() => localStorage.getItem("langLearningGameMode") || "test");
  const [language, setLanguage] = useState(() => localStorage.getItem("langLearningGameLang") || "de-DE");
  const [sections, setSections] = useState({});
  const [currentSection, setCurrentSection] = useState(null);
  const [idx, setIdx] = useState(0);
  const [isRandomOrder, setIsRandomOrder] = useState(() => JSON.parse(localStorage.getItem("langLearningGameRandom") ?? "true"));
  const [ttsProvider, setTtsProvider] = useState(() => (ELEVEN_LABS_API_KEY ? "ElevenLabs" : "System"));

  const [shuffledWords, setShuffledWords] = useState([]);
  const [shuffleVersion, setShuffleVersion] = useState(0);
  const [clicked, setClicked] = useState([]);
  const [wordStatus, setWordStatus] = useState({});
  const [showWords, setShowWords] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [speechSpeed, setSpeechSpeed] = useState(() =>
    Math.min(1.2, Math.max(0.7, parseFloat(localStorage.getItem("langLearningSpeechSpeed")) || 1.0))
  );

  const [loadingMsg, setLoadingMsg] = useState("Loading...");
  const [isLoading, setIsLoading] = useState(true);

  /* ---------- derived ---------- */
  const activePhrases = useMemo(() => {
    if (!currentSection || !sections[currentSection]) return [];
    const original = sections[currentSection];
    return isRandomOrder ? shuffleArray(original) : original;
  }, [sections, currentSection, isRandomOrder]);

  const current = useMemo(
    () =>
      activePhrases[idx] || {
        words: [],
        translation: "Loading...",
        hint: null,
        audioCache: {},
      },
    [activePhrases, idx]
  );

  const langNeedsHint = useMemo(() => HINT_LANGS.includes(language), [language]);

  /* ---------- persist ---------- */
  useEffect(() => localStorage.setItem("langLearningGameMode", mode), [mode]);
  useEffect(() => localStorage.setItem("langLearningGameLang", language), [language]);
  useEffect(() => localStorage.setItem("langLearningGameRandom", JSON.stringify(isRandomOrder)), [isRandomOrder]);
  useEffect(() => localStorage.setItem("langLearningSpeechSpeed", String(speechSpeed)), [speechSpeed]);

  /* ---------- auto speak in learn mode ---------- */
  useEffect(() => {
    if (mode !== "learn" || !current?.words?.length) return;
    
    // Add a small delay to prevent rapid-fire calls
    const timeoutId = setTimeout(() => {
      const sentence = current.words.join(" ");
      const cached = current.audioCache.fullSentence;
      handleSpeak(sentence, language, cached).then((url) => {
        if (url && !cached) current.audioCache.fullSentence = url;
      });
    }, 500); // 500ms delay
    
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, idx, current]);

  /* ---------- loading phrases when language changes ---------- */
  useEffect(() => {
    let mounted = true;
    (async () => {
      setIsLoading(true);
      setLoadingMsg(`Loading ${LANGUAGE_NAMES[language] || language} phrases...`);
      setSections({});
      setCurrentSection(null);
      setIdx(0);

      const fileMap = {
        "de-DE": "german_phrases.txt",
        "tr-TR": "phrases.txt",
        "fr-FR": "french_phrases.txt",
        "es-ES": "spanish_phrases.txt",
        "pt-PT": "portuguese_phrases.txt",
        "it-IT": "italian_phrases.txt",
        "el-GR": "greek_phrases.txt",
        "en-US": "english_phrases.txt",
        "ru-RU": "russian_phrases.txt",
        "hi-IN": "hindi_phrases.txt",
        "ar-AR": "arabic_phrases.txt",
        "fa-IR": "farsi_phrases.txt",
        "ja-JP": "japanese_phrases.txt",
      };
      const fileName = fileMap[language] || fileMap["de-DE"];
      const data = await loadPhrasesFromFile(`${process.env.PUBLIC_URL}/${fileName}`);
      if (mounted) {
        setSections(data);
        setIsLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [language]);

  /* ---------- reset UI when phrase changes ---------- */
  useEffect(() => {
    if (current?.words?.length) {
      setShuffledWords(shuffleArray(current.words));
      setShuffleVersion((v) => v + 1);
      setClicked([]);
      setWordStatus({});
      setShowWords(false);
      setShowHint(false);
      if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel();
      setIsSpeaking(false);
    } else if (!currentSection) {
      setClicked([]);
      setWordStatus({});
      setShowWords(false);
      setShowHint(false);
    }
  }, [current, currentSection]);

  /* ---------- handlers ---------- */
  const updateApiKey = useCallback(() => {
    const currentKey = localStorage.getItem(API_KEY_STORAGE_KEY) || "";
    const input = window.prompt("Enter your ElevenLabs API Key (blank to clear):", currentKey);
    if (input === null) return; // cancelled
    const key = input.trim();
    if (key) {
      ELEVEN_LABS_API_KEY = key;
      localStorage.setItem(API_KEY_STORAGE_KEY, key);
      setTtsProvider("ElevenLabs");
      alert("API key saved.");
    } else {
      ELEVEN_LABS_API_KEY = "";
      localStorage.removeItem(API_KEY_STORAGE_KEY);
      setTtsProvider("System");
      alert("API key cleared.");
    }
  }, []);

  const handleSpeak = useCallback(async (text, lang, cachedUrl = null) => {
    if (isSpeaking) return null;
    setIsSpeaking(true);
    try {
      const url = await speak(text, lang, cachedUrl, speechSpeed);
      return url;
    } finally {
      setIsSpeaking(false);
    }
  }, [isSpeaking, speechSpeed]);

  const handleWordClick = useCallback(async (word) => {
    if (!showWords || isSpeaking || isLoading || !current?.words) return;
    const expected = current.words[clicked.length];
    if (word === expected) {
      setWordStatus((p) => ({ ...p, [word]: true }));
      const newArr = [...clicked, word];
      setClicked(newArr);
      if (newArr.length === current.words.length) {
        const sentence = current.words.join(" ");
        const cache = current.audioCache.fullSentence;
        const url = await handleSpeak(sentence, language, cache);
        if (url && !cache) current.audioCache.fullSentence = url;
      }
    } else {
      setWordStatus((p) => ({ ...p, [word]: false }));
      setTimeout(() => setWordStatus((p) => ({ ...p, [word]: undefined })), 800);
    }
  }, [showWords, isSpeaking, isLoading, current, clicked, language, handleSpeak]);

  const repeatSentence = useCallback(async () => {
    if (!current?.words || clicked.length !== current.words.length || isSpeaking || isLoading) return;
    const sentence = current.words.join(" ");
    const cache = current.audioCache.fullSentence;
    await handleSpeak(sentence, language, cache);
  }, [clicked, current, isSpeaking, isLoading, language, handleSpeak]);

  const reshuffleWords = useCallback(() => {
    if (isLoading || !current?.words) return;
    setShuffledWords(shuffleArray(current.words));
    setShuffleVersion((v) => v + 1);
    setWordStatus({});
    if (!showWords) setShowWords(true);
  }, [isLoading, current, showWords]);

  const nextPhrase = useCallback(() => {
    if (!activePhrases.length || isLoading || isSpeaking) return;
    let newIdx = idx;
    if (activePhrases.length > 1) {
      if (isRandomOrder) {
        while (newIdx === idx) newIdx = Math.floor(Math.random() * activePhrases.length);
      } else newIdx = (idx + 1) % activePhrases.length;
    } else newIdx = 0;
    setIdx(newIdx);
  }, [activePhrases, idx, isRandomOrder, isLoading, isSpeaking]);

  const goHome = useCallback(() => {
    if (isLoading) return;
    setCurrentSection(null);
    setIdx(0);
    if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel();
    setIsSpeaking(false);
  }, [isLoading]);

  const selectSection = useCallback((sec) => {
    if (isLoading) return;
    setCurrentSection(sec);
    setIdx(0);
  }, [isLoading]);

  const handleLanguageChange = useCallback((e) => setLanguage(e.target.value), []);

  const handleOrderToggle = useCallback((e) => {
    setIsRandomOrder(e.target.checked);
    setIdx(0);
  }, []);

  /* ---------- mode toggle ---------- */
  const toggleMode = useCallback((newMode) => {
  setShowHint(false);
  setMode(newMode);
}, []);

// Section icon map
const SECTION_ICONS = {
  Basics: "\uD83D\uDCDD", Greetings: "\uD83D\uDC4B", Food: "\uD83C\uDF7D\uFE0F", Travel: "\u2708\uFE0F",
  Shopping: "\uD83D\uDECD\uFE0F", Numbers: "\uD83D\uDD22", Family: "\uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67", Weather: "\uD83C\uDF24\uFE0F",
  Time: "\u23F0", Directions: "\uD83E\uDDED", Health: "\uD83C\uDFE5", Work: "\uD83D\uDCBC",
  Emotions: "\uD83D\uDE0A", Home: "\uD83C\uDFE0", Nature: "\uD83C\uDF3F", Sports: "\u26BD",
  Culture: "\uD83C\uDFAD", Emergency: "\uD83D\uDEA8", Phrases: "\uD83D\uDCAC", Colors: "\uD83C\uDFA8",
};


  /* ---------- render ---------- */
  const renderHome = () => (
    <div className="home-screen">
      <div className="home-header">
        <h1>{"\uD83C\uDF0D"} Langomat</h1>
        <p>Learn languages, one phrase at a time</p>
      </div>

      <div className="home-settings">
        <select className="lang-select" value={language} onChange={handleLanguageChange}>
          {Object.entries(LANGUAGE_NAMES).map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>

        <div className="pill-toggle">
          <button className={mode === "learn" ? "active" : ""} onClick={() => toggleMode("learn")}>{"\uD83D\uDCD6"} Learn</button>
          <button className={mode === "test" ? "active" : ""} onClick={() => toggleMode("test")}>{"\u270F\uFE0F"} Test</button>
        </div>

        <button onClick={updateApiKey} className="api-key-btn" title="Set API Key">{"\u2699\uFE0F"}</button>
      </div>

      {Object.keys(sections).length ? (
        <>
          <p className="section-label">Choose a topic</p>
          <div className="section-grid">
            {Object.entries(sections).map(([sec, phrases]) => (
              <div key={sec} className="section-card" onClick={() => selectSection(sec)}>
                <span className="section-icon">{SECTION_ICONS[sec] || "\uD83D\uDCDA"}</span>
                <span className="section-name">{sec}</span>
                <span className="section-count">{phrases.length} phrases</span>
              </div>
            ))}
          </div>
        </>
      ) : !isLoading && (
        <p style={{ color: 'var(--text-muted)', marginTop: 20 }}>Loading sections{"\u2026"}</p>
      )}
    </div>
  );

  const renderGame = () => {
    const total = activePhrases.length;
    const progress = total > 0 ? ((idx + 1) / total) * 100 : 0;

    return (
      <div className="game-screen">
        {/* Progress bar */}
        <div className="progress-bar-wrap">
          <div className="progress-bar-fill" style={{ width: `${progress}%` }} />
        </div>

        {/* Top bar */}
        <div className="top-bar">
          <button className="back-btn" onClick={goHome} disabled={isLoading} title="Home">{"\u2190"}</button>
          <span className="section-title">{currentSection}</span>
          <div className="pill-toggle">
            <button className={mode === "learn" ? "active" : ""} onClick={() => toggleMode("learn")}>Learn</button>
            <button className={mode === "test" ? "active" : ""} onClick={() => toggleMode("test")}>Test</button>
          </div>
        </div>

        {/* Controls row */}
        <div className="controls-row">
          <div className="pill-toggle">
            <button className={isRandomOrder ? "active" : ""} onClick={() => { setIsRandomOrder(true); setIdx(0); }}>Random</button>
            <button className={!isRandomOrder ? "active" : ""} onClick={() => { setIsRandomOrder(false); setIdx(0); }}>Order</button>
          </div>
          <div className="speed-control">
            <span>{"\uD83D\uDC22"}</span>
            <input type="range" className="speed-slider" min="0.7" max="1.2" step="0.1" value={speechSpeed}
              onChange={(e) => setSpeechSpeed(parseFloat(e.target.value))} />
            <span>{"\uD83D\uDC07"}</span>
            <span>{speechSpeed.toFixed(1)}x</span>
          </div>
        </div>

        {/* Sentence card */}
        <div className="sentence-card">
          <span className="sentence-text">
            {mode === "learn" ? current.words.join(" ") : (clicked.join(" ") || "\u00A0")}
          </span>
          <button
            className={`speak-btn ${isSpeaking ? "speaking" : ""}`}
            title="Play sentence"
            disabled={isSpeaking}
            onClick={() => handleSpeak(current.words.join(" "), language, current.audioCache.fullSentence)}
          >
            {isSpeaking ? "\uD83D\uDCE2" : "\uD83D\uDD0A"}
          </button>
        </div>

        {/* Translation */}
        <div className="translation-card">{current.translation}</div>

        {/* Hint */}
        {((mode === "learn" && langNeedsHint && current.hint) ||
          (mode === "test" && showHint && current.hint)) && (
          <div className="hint-card">{"\uD83D\uDCA1"} {current.hint}</div>
        )}

        {/* Action buttons */}
        <div className="action-row">
          {mode === "test" && (
            <>
              <button className="btn btn-outline" onClick={reshuffleWords}>
                {showWords ? "Reshuffle" : "Show Words"}
              </button>
              {langNeedsHint && current.hint && (
                <button className="btn btn-ghost" onClick={() => setShowHint((v) => !v)} disabled={isLoading || isSpeaking}>
                  {showHint ? "Hide Hint" : "Hint"}
                </button>
              )}
            </>
          )}
          <button className="btn btn-primary" onClick={nextPhrase} disabled={isLoading || isSpeaking}>
            Next {"\u2192"}
          </button>
        </div>

        {/* Word tiles */}
        {mode === "test" && (
          <div className="tiles-area">
            {shuffledWords.map((w, i) => (
              <WordTile key={`${w}-${i}-${shuffleVersion}`} word={w} hidden={!showWords || clicked.includes(w)} isCorrect={wordStatus[w]} onClick={handleWordClick} />
            ))}
            {!showWords && <div className="tiles-placeholder">Tap Show Words to begin</div>}
          </div>
        )}

        {/* Progress text */}
        {total > 0 && <p className="progress-text">Phrase {idx + 1} of {total}</p>}
      </div>
    );
  };

  return (
    <div className="app">
      <LoadingOverlay isLoading={isLoading} message={loadingMsg} />
      {!isLoading && (currentSection === null ? renderHome() : renderGame())}
    </div>
  );
}
