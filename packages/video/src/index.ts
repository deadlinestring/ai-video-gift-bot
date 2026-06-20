import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export interface BasicVideoInput { photoPath: string; audioPath?: string; script: string; outputPath: string; durationSeconds?: number; }
export type CommandRunner = (command: string, args: string[], cwd: string) => Promise<void>;
export const runCommand: CommandRunner = (command, args, cwd) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { cwd, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", chunk => { stderr += String(chunk); });
  child.once("error", reject);
  child.once("close", code => code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-2000)}`)));
});

function srt(text: string, seconds: number) {
  const safe = text.replace(/\r?\n/g, " ").replace(/<[^>]*>/g, "");
  return `1\n00:00:00,000 --> 00:00:${String(seconds).padStart(2, "0")},000\n${safe}\n`;
}

export class FfmpegVideoRenderer {
  constructor(private readonly runner: CommandRunner = runCommand, private readonly executable = "ffmpeg") {}
  async renderBasic(input: BasicVideoInput): Promise<string> {
    const duration = input.durationSeconds ?? 4;
    const cwd = dirname(input.outputPath);
    await mkdir(cwd, { recursive: true });
    const subtitleName = `subtitle-${Date.now()}.srt`;
    await writeFile(join(cwd, subtitleName), srt(input.script, duration), "utf8");
    const args = ["-y", "-loop", "1", "-i", input.photoPath];
    if (input.audioPath) args.push("-i", input.audioPath);
    args.push("-vf", `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='min(zoom+0.0008,1.08)':d=${duration * 25}:s=1080x1920:fps=25,subtitles=${subtitleName}:force_style='Alignment=2,FontSize=34,MarginV=130,Outline=2'`, "-t", String(duration), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart");
    if (input.audioPath) args.push("-c:a", "aac", "-shortest");
    else args.push("-an");
    args.push(basename(input.outputPath));
    await this.runner(this.executable, args, cwd);
    return input.outputPath;
  }
}
