import { GoogleGenAI } from '@google/genai';
import type {
  AiInsights,
  HostSessionDetail,
  QuestionClustersData,
  QuestionView,
} from '../types.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export async function generateSessionAiInsights(
  detail: HostSessionDetail,
): Promise<AiInsights> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const pollSummary = detail.polls.map((p) => ({
    question: p.question,
    type: p.pollType,
    status: p.status,
    totalRespondents: p.totalRespondents,
    options: p.options.map((o) => ({
      option: o.optionText,
      votes: o.votes,
      percentage: o.percentage,
    })),
    wordCloud: p.wordCloud?.slice(0, 20),
  }));

  const questionSummary = detail.questions
    .filter((q) => q.status !== 'rejected')
    .map((q) => ({
      text: q.questionText,
      upvotes: q.upvotes,
      status: q.status,
      hostReply: q.hostReply || undefined,
    }));

  const quizSummary = detail.quizzes.map((qz) => ({
    title: qz.title,
    questions: qz.questions.map((qq) => ({
      question: qq.questionText,
      responses: qq.responseCount ?? 0,
      correctCount: qq.correctCount ?? 0,
    })),
  }));

  const feedbackSummary = detail.feedback.map((f) => ({
    rating: f.rating,
    comment: f.comment,
  }));

  const payload = {
    sessionTitle: detail.session.title,
    sessionDescription: detail.session.description,
    participantCount: detail.session.participantCount,
    paceSignals: detail.pace,
    reactions: detail.reactions,
    polls: pollSummary,
    questions: questionSummary,
    quizzes: quizSummary,
    averageRating: detail.averageRating,
    feedback: feedbackSummary,
  };

  const prompt = `Analyze the following live presentation session data and produce actionable audience insights for the presenter. Distinguish clearly between observed audience responses and your interpretation. Be concise, specific, and grounded strictly in the provided data.

Session Data:
${JSON.stringify(payload, null, 2)}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction:
      'You are an expert presentation analytics assistant. Summarize audience feedback, identify recurring questions and concerns, spot comprehension gaps from poll/word-cloud/quiz/pace/reaction signals, and propose practical follow-ups for the host.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          executiveSummary: {
            type: 'string',
            description: '2-3 sentence summary of session engagement and key takeaways.',
          },
          recurringThemes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                theme: { type: 'string' },
                frequency: { type: 'string' },
                description: { type: 'string' },
              },
              required: ['theme', 'frequency', 'description'],
            },
          },
          commonConcerns: {
            type: 'array',
            items: { type: 'string' },
          },
          areasNeedingClarification: {
            type: 'array',
            items: { type: 'string' },
          },
          audienceSentiment: {
            type: 'string',
            description: 'Overall sentiment assessment based on pace, reactions, ratings, and questions.',
          },
          recommendedFollowUps: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: [
          'executiveSummary',
          'recurringThemes',
          'commonConcerns',
          'areasNeedingClarification',
          'audienceSentiment',
          'recommendedFollowUps',
        ],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('AI model returned an empty response.');
  }

  const parsed = JSON.parse(rawText) as Omit<AiInsights, 'generatedAt'>;
  return {
    ...parsed,
    generatedAt: new Date().toISOString(),
  };
}

export async function groupSessionQuestionsWithAi(
  questionsList: QuestionView[],
): Promise<QuestionClustersData> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const eligible = questionsList.filter((q) => q.status !== 'rejected');
  if (eligible.length === 0) {
    return { clusters: [], generatedAt: new Date().toISOString() };
  }

  const compact = eligible.map((q) => ({
    id: q.id,
    text: q.questionText,
    upvotes: q.upvotes,
  }));

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: `Group these audience questions by shared topic so the presenter can address similar questions together. Use only the exact IDs provided and place each question in at most one cluster.

Questions:
${JSON.stringify(compact, null, 2)}`,
    system_instruction:
      'Return concise topic clusters for a live Q&A presenter. Cluster labels should be 2-5 words, summaries 1 short sentence.',
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          clusters: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                summary: { type: 'string' },
                questionIds: {
                  type: 'array',
                  items: { type: 'integer' },
                },
              },
              required: ['label', 'summary', 'questionIds'],
            },
          },
        },
        required: ['clusters'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('AI model returned an empty grouping response.');
  }

  const parsed = JSON.parse(rawText) as {
    clusters: Array<{ label: string; summary: string; questionIds: number[] }>;
  };

  const validMap = new Map(eligible.map((q) => [q.id, q]));
  const clusters = (parsed.clusters || [])
    .map((c) => {
      const uniqueIds = Array.from(new Set(c.questionIds)).filter((id) => validMap.has(id));
      const totalUpvotes = uniqueIds.reduce((sum, id) => sum + (validMap.get(id)?.upvotes ?? 0), 0);
      return {
        label: String(c.label || 'Topic Group').trim().slice(0, 80),
        summary: String(c.summary || '').trim().slice(0, 220),
        questionIds: uniqueIds,
        totalUpvotes,
      };
    })
    .filter((c) => c.questionIds.length > 0)
    .sort((a, b) => b.totalUpvotes - a.totalUpvotes || b.questionIds.length - a.questionIds.length);

  return {
    clusters,
    generatedAt: new Date().toISOString(),
  };
}

export async function verifyMessageWithAiModeration(text: string): Promise<{
  abusive: boolean;
  reason: string;
} | null> {
  if (!process.env.GEMINI_API_KEY) return null;
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Evaluate whether this classroom/event Q&A submission is abusive, harassing, hateful, or genuinely inappropriate for a live presentation room. Benign technical phrases or harmless humor should NOT be marked abusive.

Message:
${JSON.stringify(text.slice(0, 600))}`,
      system_instruction:
        'Be fair and context-aware. Mark abusive=true only for insults, harassment, hate speech, threats, or explicit profanity directed at people or disrupting the room.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            abusive: { type: 'boolean' },
            reason: { type: 'string' },
          },
          required: ['abusive', 'reason'],
        },
      },
    });
    const raw = interaction.output_text?.trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { abusive?: boolean; reason?: string };
    return {
      abusive: Boolean(parsed.abusive),
      reason: String(parsed.reason || 'Inappropriate language detected').slice(0, 180),
    };
  } catch (err) {
    console.warn('AI moderation check skipped due to error:', err);
    return null;
  }
}
