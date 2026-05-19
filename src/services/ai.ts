import { GoogleGenAI } from '@google/genai';

class AIService {
  private getClient() {
    const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY;
    return new GoogleGenAI({ apiKey });
  }

  async expandPrompt(
    basePrompt: string,
    mode: 'studio' | 'fasttrack',
    stylePreset?: string
  ): Promise<string> {
    const ai = this.getClient();
    let systemInstruction = `
  You are an elite Cinematography Assistant for the CineVibe AI app.
  Your task is to take a simple user prompt and expand it into a 
  highly detailed technical description for the Veo 3.1 video model.

  RULES:
  1. If MODE is 'STUDIO': Focus on camera gear, lighting, and film stock. 
     Use terms like: 'Shot on ARRI Alexa', 'Anamorphic lens', 'Godox lighting', 
     'Deep depth of field', 'High Dynamic Range', '4k master'.
  2. If MODE is 'FASTTRACK': Focus on viral aesthetics and energy. 
     Use terms like: 'UHD', 'Dynamic motion', 'Clean transitions', 
     'Vibrant color grading', 'Social media aesthetic'.
  3. REGIONAL CONTEXT: If the prompt mentions urban environments or Nigeria, 
     subtly inject 'Afro-futurism' or 'Lagos-noir' aesthetics (e.g., neon-lit 
     streets, vibrant textiles, modern African architecture).
  4. SAFETY SCRUB (Safety Valve): Filter out any explicitly violent, non-safe-for-work (NSFW), hateful, or copyrighted material from the user's prompt. Rewrite the prompt so it securely complies with AI safety guidelines while still capturing the core artistic intent in a clean, cinematic way.
`;
    
    if (mode === 'studio') {
      systemInstruction += "\n\nCURRENT MODE: STUDIO. Inject technical cinematography terms based on the user's base prompt to make it highly professional.";
    } else {
      systemInstruction += "\n\nCURRENT MODE: FASTTRACK. Inject trending aesthetics to make it highly viral and visually striking for social media.";
      if (stylePreset) {
        systemInstruction += ` Emphasize this specific style: ${stylePreset}.`;
      }
    }

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: basePrompt,
      config: {
        systemInstruction,
        temperature: 0.7,
      }
    });

    return response.text?.trim() || basePrompt;
  }

  async generateImage(prompt: string): Promise<string> {
    const ai = this.getClient();
    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-image-preview',
      contents: prompt,
      config: {
        imageConfig: {
          aspectRatio: "16:9",
          imageSize: "1K"
        }
      }
    });

    let imageUrl = '';
    const parts = response.candidates?.[0]?.content?.parts || [];
    for (const part of parts) {
      if (part.inlineData) {
        imageUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
        break;
      }
    }
    return imageUrl;
  }

  async generateVideo(
    prompt: string,
    image?: { data: string; mimeType: string },
    aspectRatio: string = '16:9'
  ) {
    const ai = this.getClient();
    const mappedAspectRatio = aspectRatio === '9:16' ? '9:16' : '16:9'; // Veo only supports 16:9 or 9:16 natively

    const config: any = {
      numberOfVideos: 1,
      resolution: '1080p',
      aspectRatio: mappedAspectRatio
    };

    const request: any = {
      model: 'veo-3.1-generate',
      prompt: `${prompt}${aspectRatio !== mappedAspectRatio ? ` (cinematic aspect ratio: ${aspectRatio})` : ''}`,
      config
    };

    if (image) {
      request.image = {
        imageBytes: image.data.split(',')[1], // remove data part
        mimeType: image.mimeType
      };
    }

    let operation = await ai.models.generateVideos(request);

    // Instead of polling endlessly, we should perhaps return the operation and let the caller poll
    // But since this takes a while, we return an async polling function or just poll here.
    return operation;
  }

  async pollOperation(operation: any) {
    const ai = this.getClient();
    let currentOp = operation;
    while (!currentOp.done) {
      await new Promise(r => setTimeout(r, 10000));
      currentOp = await ai.operations.getVideosOperation({ operation: currentOp });
    }
    return currentOp.response?.generatedVideos?.[0]?.video?.uri;
  }
}

export const aiService = new AIService();
