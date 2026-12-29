// OpenGL 3.3 functions that the system does not export by itself.
static PFNGLACTIVETEXTUREPROC p_glActiveTexture;
#define glActiveTexture p_glActiveTexture
static PFNGLATTACHSHADERPROC p_glAttachShader;
#define glAttachShader p_glAttachShader
static PFNGLBINDATTRIBLOCATIONPROC p_glBindAttribLocation;
#define glBindAttribLocation p_glBindAttribLocation
static PFNGLBINDBUFFERPROC p_glBindBuffer;
#define glBindBuffer p_glBindBuffer
static PFNGLBINDBUFFERRANGEPROC p_glBindBufferRange;
#define glBindBufferRange p_glBindBufferRange
static PFNGLBINDVERTEXARRAYPROC p_glBindVertexArray;
#define glBindVertexArray p_glBindVertexArray
static PFNGLBLENDFUNCSEPARATEPROC p_glBlendFuncSeparate;
#define glBlendFuncSeparate p_glBlendFuncSeparate
static PFNGLBUFFERDATAPROC p_glBufferData;
#define glBufferData p_glBufferData
static PFNGLCOMPILESHADERPROC p_glCompileShader;
#define glCompileShader p_glCompileShader
static PFNGLCREATEPROGRAMPROC p_glCreateProgram;
#define glCreateProgram p_glCreateProgram
static PFNGLCREATESHADERPROC p_glCreateShader;
#define glCreateShader p_glCreateShader
static PFNGLDELETEBUFFERSPROC p_glDeleteBuffers;
#define glDeleteBuffers p_glDeleteBuffers
static PFNGLDELETEPROGRAMPROC p_glDeleteProgram;
#define glDeleteProgram p_glDeleteProgram
static PFNGLDELETESHADERPROC p_glDeleteShader;
#define glDeleteShader p_glDeleteShader
static PFNGLDELETEVERTEXARRAYSPROC p_glDeleteVertexArrays;
#define glDeleteVertexArrays p_glDeleteVertexArrays
static PFNGLENABLEVERTEXATTRIBARRAYPROC p_glEnableVertexAttribArray;
#define glEnableVertexAttribArray p_glEnableVertexAttribArray
static PFNGLDISABLEVERTEXATTRIBARRAYPROC p_glDisableVertexAttribArray;
#define glDisableVertexAttribArray p_glDisableVertexAttribArray
static PFNGLGENBUFFERSPROC p_glGenBuffers;
#define glGenBuffers p_glGenBuffers
static PFNGLGENVERTEXARRAYSPROC p_glGenVertexArrays;
#define glGenVertexArrays p_glGenVertexArrays
static PFNGLGENERATEMIPMAPPROC p_glGenerateMipmap;
#define glGenerateMipmap p_glGenerateMipmap
static PFNGLGETPROGRAMINFOLOGPROC p_glGetProgramInfoLog;
#define glGetProgramInfoLog p_glGetProgramInfoLog
static PFNGLGETPROGRAMIVPROC p_glGetProgramiv;
#define glGetProgramiv p_glGetProgramiv
static PFNGLGETSHADERINFOLOGPROC p_glGetShaderInfoLog;
#define glGetShaderInfoLog p_glGetShaderInfoLog
static PFNGLGETSHADERIVPROC p_glGetShaderiv;
#define glGetShaderiv p_glGetShaderiv
static PFNGLGETUNIFORMBLOCKINDEXPROC p_glGetUniformBlockIndex;
#define glGetUniformBlockIndex p_glGetUniformBlockIndex
static PFNGLGETUNIFORMLOCATIONPROC p_glGetUniformLocation;
#define glGetUniformLocation p_glGetUniformLocation
static PFNGLLINKPROGRAMPROC p_glLinkProgram;
#define glLinkProgram p_glLinkProgram
static PFNGLSHADERSOURCEPROC p_glShaderSource;
#define glShaderSource p_glShaderSource
static PFNGLSTENCILOPSEPARATEPROC p_glStencilOpSeparate;
#define glStencilOpSeparate p_glStencilOpSeparate
static PFNGLUNIFORM1IPROC p_glUniform1i;
#define glUniform1i p_glUniform1i
static PFNGLUNIFORM2FVPROC p_glUniform2fv;
#define glUniform2fv p_glUniform2fv
static PFNGLUNIFORM4FVPROC p_glUniform4fv;
#define glUniform4fv p_glUniform4fv
static PFNGLUNIFORMBLOCKBINDINGPROC p_glUniformBlockBinding;
#define glUniformBlockBinding p_glUniformBlockBinding
static PFNGLUSEPROGRAMPROC p_glUseProgram;
#define glUseProgram p_glUseProgram
static PFNGLVERTEXATTRIBPOINTERPROC p_glVertexAttribPointer;
#define glVertexAttribPointer p_glVertexAttribPointer
static bool load_gl(void) { bool all = true;
    all &= (p_glActiveTexture = (PFNGLACTIVETEXTUREPROC)SDL_GL_GetProcAddress("glActiveTexture")) != NULL;
    all &= (p_glAttachShader = (PFNGLATTACHSHADERPROC)SDL_GL_GetProcAddress("glAttachShader")) != NULL;
    all &= (p_glBindAttribLocation = (PFNGLBINDATTRIBLOCATIONPROC)SDL_GL_GetProcAddress("glBindAttribLocation")) != NULL;
    all &= (p_glBindBuffer = (PFNGLBINDBUFFERPROC)SDL_GL_GetProcAddress("glBindBuffer")) != NULL;
    all &= (p_glBindBufferRange = (PFNGLBINDBUFFERRANGEPROC)SDL_GL_GetProcAddress("glBindBufferRange")) != NULL;
    all &= (p_glBindVertexArray = (PFNGLBINDVERTEXARRAYPROC)SDL_GL_GetProcAddress("glBindVertexArray")) != NULL;
    all &= (p_glBlendFuncSeparate = (PFNGLBLENDFUNCSEPARATEPROC)SDL_GL_GetProcAddress("glBlendFuncSeparate")) != NULL;
    all &= (p_glBufferData = (PFNGLBUFFERDATAPROC)SDL_GL_GetProcAddress("glBufferData")) != NULL;
    all &= (p_glCompileShader = (PFNGLCOMPILESHADERPROC)SDL_GL_GetProcAddress("glCompileShader")) != NULL;
    all &= (p_glCreateProgram = (PFNGLCREATEPROGRAMPROC)SDL_GL_GetProcAddress("glCreateProgram")) != NULL;
    all &= (p_glCreateShader = (PFNGLCREATESHADERPROC)SDL_GL_GetProcAddress("glCreateShader")) != NULL;
    all &= (p_glDeleteBuffers = (PFNGLDELETEBUFFERSPROC)SDL_GL_GetProcAddress("glDeleteBuffers")) != NULL;
    all &= (p_glDeleteProgram = (PFNGLDELETEPROGRAMPROC)SDL_GL_GetProcAddress("glDeleteProgram")) != NULL;
    all &= (p_glDeleteShader = (PFNGLDELETESHADERPROC)SDL_GL_GetProcAddress("glDeleteShader")) != NULL;
    all &= (p_glDeleteVertexArrays = (PFNGLDELETEVERTEXARRAYSPROC)SDL_GL_GetProcAddress("glDeleteVertexArrays")) != NULL;
    all &= (p_glEnableVertexAttribArray = (PFNGLENABLEVERTEXATTRIBARRAYPROC)SDL_GL_GetProcAddress("glEnableVertexAttribArray")) != NULL;
    all &= (p_glDisableVertexAttribArray = (PFNGLDISABLEVERTEXATTRIBARRAYPROC)SDL_GL_GetProcAddress("glDisableVertexAttribArray")) != NULL;
    all &= (p_glGenBuffers = (PFNGLGENBUFFERSPROC)SDL_GL_GetProcAddress("glGenBuffers")) != NULL;
    all &= (p_glGenVertexArrays = (PFNGLGENVERTEXARRAYSPROC)SDL_GL_GetProcAddress("glGenVertexArrays")) != NULL;
    all &= (p_glGenerateMipmap = (PFNGLGENERATEMIPMAPPROC)SDL_GL_GetProcAddress("glGenerateMipmap")) != NULL;
    all &= (p_glGetProgramInfoLog = (PFNGLGETPROGRAMINFOLOGPROC)SDL_GL_GetProcAddress("glGetProgramInfoLog")) != NULL;
    all &= (p_glGetProgramiv = (PFNGLGETPROGRAMIVPROC)SDL_GL_GetProcAddress("glGetProgramiv")) != NULL;
    all &= (p_glGetShaderInfoLog = (PFNGLGETSHADERINFOLOGPROC)SDL_GL_GetProcAddress("glGetShaderInfoLog")) != NULL;
    all &= (p_glGetShaderiv = (PFNGLGETSHADERIVPROC)SDL_GL_GetProcAddress("glGetShaderiv")) != NULL;
    all &= (p_glGetUniformBlockIndex = (PFNGLGETUNIFORMBLOCKINDEXPROC)SDL_GL_GetProcAddress("glGetUniformBlockIndex")) != NULL;
    all &= (p_glGetUniformLocation = (PFNGLGETUNIFORMLOCATIONPROC)SDL_GL_GetProcAddress("glGetUniformLocation")) != NULL;
    all &= (p_glLinkProgram = (PFNGLLINKPROGRAMPROC)SDL_GL_GetProcAddress("glLinkProgram")) != NULL;
    all &= (p_glShaderSource = (PFNGLSHADERSOURCEPROC)SDL_GL_GetProcAddress("glShaderSource")) != NULL;
    all &= (p_glStencilOpSeparate = (PFNGLSTENCILOPSEPARATEPROC)SDL_GL_GetProcAddress("glStencilOpSeparate")) != NULL;
    all &= (p_glUniform1i = (PFNGLUNIFORM1IPROC)SDL_GL_GetProcAddress("glUniform1i")) != NULL;
    all &= (p_glUniform2fv = (PFNGLUNIFORM2FVPROC)SDL_GL_GetProcAddress("glUniform2fv")) != NULL;
    all &= (p_glUniform4fv = (PFNGLUNIFORM4FVPROC)SDL_GL_GetProcAddress("glUniform4fv")) != NULL;
    all &= (p_glUniformBlockBinding = (PFNGLUNIFORMBLOCKBINDINGPROC)SDL_GL_GetProcAddress("glUniformBlockBinding")) != NULL;
    all &= (p_glUseProgram = (PFNGLUSEPROGRAMPROC)SDL_GL_GetProcAddress("glUseProgram")) != NULL;
    all &= (p_glVertexAttribPointer = (PFNGLVERTEXATTRIBPOINTERPROC)SDL_GL_GetProcAddress("glVertexAttribPointer")) != NULL;
    return all; }
