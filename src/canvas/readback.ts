// A picture of a container read back from the GPU without stalling the page.
//
// Pixi's `extract.canvas` reads pixels with a plain `readPixels`, which waits
// for the GPU to finish everything queued before it: on a fresh WebGL context
// (every hidden editor of the project's PNG archive) that includes compiling
// the shaders, ~0.3–0.8 s on the main thread per picture. Here the pixels go
// into a pixel buffer instead, a fence marks the end of the queued work and
// the page polls it between tasks; only the copy out of the buffer runs on
// the main thread. The pixels are the same as Pixi's (rows top down, alpha as
// drawn). Without WebGL 2 it falls back to Pixi's own readback.

import type { GenerateTextureOptions, Renderer, Texture, WebGLRenderer } from "pixi.js";

// How often the fence is checked while the GPU works (ms).
const POLL_MS = 4;

export async function extractCanvas(
  renderer: Renderer,
  options: GenerateTextureOptions,
): Promise<HTMLCanvasElement> {
  const texture = renderer.textureGenerator.generateTexture(options);
  try {
    const gl = "gl" in renderer ? renderer.gl : null;
    if (typeof WebGL2RenderingContext === "undefined" || !(gl instanceof WebGL2RenderingContext)) {
      return renderer.texture.generateCanvas(texture) as HTMLCanvasElement;
    }
    const { pixels, width, height } = await readPixels(renderer as WebGLRenderer, gl, texture);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")?.putImageData(new ImageData(pixels, width, height), 0, 0);
    return canvas;
  } finally {
    texture.destroy(true);
  }
}

// Pixi's GlTextureSystem.getPixels, with the read going through a buffer.
async function readPixels(
  renderer: WebGLRenderer,
  gl: WebGL2RenderingContext,
  texture: Texture,
): Promise<{ pixels: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }> {
  const resolution = texture.source.resolution;
  const frame = texture.frame;
  const width = Math.max(Math.round(frame.width * resolution), 1);
  const height = Math.max(Math.round(frame.height * resolution), 1);
  const size = 4 * width * height;
  const target = renderer.renderTarget.getRenderTarget(texture);
  const glTarget = renderer.renderTarget.getGpuRenderTarget(target);
  renderer.renderTarget.adaptor.bindFramebuffer(glTarget.resolveTargetFramebuffer);
  const buffer = gl.createBuffer();
  try {
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
    gl.readPixels(
      Math.round(frame.x * resolution),
      Math.round(frame.y * resolution),
      width,
      height,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      0,
    );
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    await gpuDone(gl);
    const pixels = new Uint8ClampedArray(size);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return { pixels, width, height };
  } finally {
    gl.deleteBuffer(buffer);
  }
}

// Resolves once the GPU has done what was queued so far (the fence's status
// is refreshed between tasks, so it is checked on a timer).
function gpuDone(gl: WebGL2RenderingContext): Promise<void> {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) {
    return Promise.resolve();
  }
  gl.flush();
  return new Promise<void>((resolve, reject) => {
    const check = () => {
      if (gl.isContextLost()) {
        gl.deleteSync(sync);
        reject(new Error("WebGL context lost"));
        return;
      }
      const status = gl.clientWaitSync(sync, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) {
        setTimeout(check, POLL_MS);
        return;
      }
      gl.deleteSync(sync);
      if (status === gl.WAIT_FAILED) {
        reject(new Error("WebGL fence failed"));
      } else {
        resolve();
      }
    };
    check();
  });
}
