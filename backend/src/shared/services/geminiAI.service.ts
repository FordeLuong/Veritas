import { GoogleGenerativeAI } from "@google/generative-ai";
import dotenv from "dotenv";
import { redisClient } from "@shared/utils/redis.util";
import { tokenConfig } from "@shared/config/token.config";
import { REDIS_KEYS } from "@shared/constants/redis.constants";
import { Types } from "mongoose";
import { PredictionHistoryModel } from "@modules/prediction/models/prediction_history.model";

dotenv.config();

const apiKey = process.env.GOOGLE_API_KEY;
if (!apiKey) {
  throw new Error("GOOGLE_API_KEY is not defined in the .env file");
}

const genAI = new GoogleGenerativeAI(apiKey);
const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });

interface RedisChatSession {
  lang: "vi" | "en";
  history: { role: string; parts: { text: string }[] }[];
}

function getChatRedisKey(
  userId: string | undefined,
  guestIdentifier: string | undefined,
  historyId: string
): string {
  if (userId) {
    return `${REDIS_KEYS.CHAT_SESSION_PREFIX}user:${userId}:${historyId}`;
  }
  if (guestIdentifier) {
    return `${REDIS_KEYS.CHAT_SESSION_PREFIX}guest:${guestIdentifier}:${historyId}`;
  }
  return `${REDIS_KEYS.CHAT_SESSION_PREFIX}anon:${historyId}`;
}

export async function getChatHistory(
  userId: string | undefined,
  guestIdentifier: string | undefined,
  historyId: string
): Promise<RedisChatSession["history"]> {
  // Resolve contextId (Media ID if available, otherwise historyId)
  let contextId = historyId;
  try {
    let historyItem = await PredictionHistoryModel.findById(historyId);

    // FALLBACK: If historyId is actually a Media ID, find the latest history for it
    if (!historyItem && Types.ObjectId.isValid(historyId)) {
      historyItem = await PredictionHistoryModel.findOne({ media: historyId }).sort({ createdAt: -1 });
    }

    if (historyItem?.media) {
      contextId = historyItem.media.toString();
    }
  } catch (e) {
    // Fallback to historyId if lookup fails
  }

  const chatRedisKey = getChatRedisKey(userId, guestIdentifier, contextId);
  if (!redisClient) {
    return [];
  }

  const sessionStr = await redisClient.get(chatRedisKey);
  if (sessionStr) {
    try {
      const session: RedisChatSession = JSON.parse(sessionStr);
      return session.history;
    } catch (e) { }
  }
  return [];
}

async function addToRedisHistory(
  key: string,
  role: "user" | "model",
  content: string
) {
  if (!redisClient) {
    return;
  }

  const sessionStr = await redisClient.get(key);
  let session: RedisChatSession | null = null;
  if (sessionStr) {
    try {
      session = JSON.parse(sessionStr);
    } catch (e) {
      session = null;
    }
  }

  if (!session) {
    session = { lang: "vi", history: [] }; // Default to 'vi', will be synced on next askGemini
  }

  session.history.push({ role, parts: [{ text: content }] });

  if (session.history.length > 22) {
    const systemMessages = session.history.slice(0, 2);
    const recentMessages = session.history.slice(-20);
    session.history = [...systemMessages, ...recentMessages];
  }

  await redisClient.set(key, JSON.stringify(session), {
    EX: tokenConfig.access.expirationSeconds,
  });
}

export async function askGemini(
  historyId: string,
  userMessage: string,
  lang: "vi" | "en" = "vi",
  userId: string | undefined,
  guestIdentifier: string | undefined,
  ocrContext: string = ""
): Promise<{ reply: string; initialMessage?: string }> {
  try {
    let historyItem = await PredictionHistoryModel.findById(historyId);

    // FALLBACK: If historyId is actually a Media ID, find the latest history for it
    if (!historyItem && Types.ObjectId.isValid(historyId)) {
      historyItem = await PredictionHistoryModel.findOne({ media: historyId }).sort({ createdAt: -1 });
    }

    let extractedDataStr = "Không có dữ liệu trích xuất.";
    let docType = "Tài liệu";
    let contextId = historyId;

    if (historyItem) {
      const { extracted_data, document_type, media } = historyItem;
      extractedDataStr = extracted_data ? JSON.stringify(extracted_data, null, 2) : extractedDataStr;
      docType = document_type || docType;
      if (media) contextId = media.toString();
    } else {
      docType = "Tài liệu (Phiên hiện tại)";
      if (ocrContext) extractedDataStr = "Dữ liệu chỉ có trong nội dung OCR bên dưới.";
    }

    const chatRedisKey = getChatRedisKey(userId, guestIdentifier, contextId);

    const systemPromptText =
      lang === "en"
        ? `You are a helpful AI document assistant. 
Your goal is to answer user questions based on the provided document data.
---
[DOCUMENT DATA (JSON)]
${extractedDataStr}

[DETAILED TEXT CONTENT (OCR)]
${ocrContext || "No additional text context available."}
---
RULES:
1. NEVER return raw internal IDs (like 24-character strings).
2. Answer in plain, natural language.
3. If information is missing, say you don't know based on the document.
`
        : `Bạn là trợ lý AI thông minh chuyên phân tích tài liệu.
Nhiệm vụ của bạn là trả lời câu hỏi của người dùng dựa trên dữ liệu tài liệu được cung cấp dưới đây.
---
[DỮ LIỆU TRÍCH XUẤT (JSON)]
${extractedDataStr}

[NỘI DUNG VĂN BẢN CHI TIẾT (OCR)]
${ocrContext || "Không có thêm nội dung văn bản."}
---
QUY TẮC QUAN TRỌNG:
1. TUYỆT ĐỐI KHÔNG trả về các chuỗi ID kỹ thuật (chuỗi 24 ký tự).
2. Trả lời bằng ngôn ngữ tự nhiên, dễ hiểu.
3. Nếu không tìm thấy thông tin trong tài liệu, hãy trả lời là bạn không tìm thấy thông tin đó.
`;

    let session: RedisChatSession | null = null;
    let initialMessage: string | undefined = undefined;

    if (redisClient) {
      const sessionStr = await redisClient.get(chatRedisKey);
      if (sessionStr) {
        try {
          session = JSON.parse(sessionStr);
        } catch (e) {
          session = null;
        }
      }
    }

    if (!session || session.lang !== lang) {
      session = { lang, history: [] };
    }

    // ALWAYS inject the document context into the current message to ensure Gemini has the latest data
    // This fixes the issue where Gemini "forgets" the document data in long sessions or if extraction was delayed.
    const augmentedUserMessage = `--- DOCUMENT CONTEXT ---
${systemPromptText}
--- END CONTEXT ---

USER QUESTION: ${userMessage}`;

    const chat = model.startChat({
      history: session.history,
    });

    const result = await chat.sendMessage(augmentedUserMessage);
    const reply = result.response.text();

    await addToRedisHistory(chatRedisKey, "user", userMessage);
    await addToRedisHistory(chatRedisKey, "model", reply);

    return { reply, initialMessage };
  } catch (error) {
    const errorMessage =
      lang === "en"
        ? "I'm having a little trouble interpreting this document right now. Please try again in a moment."
        : "Mình đang gặp chút sự cố khi phân tích tài liệu này, bạn thử lại sau nhé.";

    return { reply: errorMessage };
  }
}

