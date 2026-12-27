#include <windows.h>
#include <string>

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR args, int) {
    wchar_t path[32768];
    DWORD size = GetModuleFileNameW(nullptr, path, _countof(path));
    if (!size || size == _countof(path)) return 1;
    std::wstring root(path, size);
    root.resize(root.rfind(L'\\') + 1);
    auto runtime = root + L"runtime\\NCM PixelBar Lyrics.exe";
    auto entry = root + L"app\\app\\main.js";
    auto command = L"\"" + runtime + L"\" \"" + entry + L"\" " + args;

    SetEnvironmentVariableW(L"NODE_OPTIONS", nullptr);
    SetEnvironmentVariableW(L"NODE_PATH", nullptr);
    STARTUPINFOW startup{sizeof(startup)};
    if (*args) {
        startup.dwFlags = STARTF_USESTDHANDLES;
        startup.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
        startup.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
        startup.hStdError = GetStdHandle(STD_ERROR_HANDLE);
    }
    PROCESS_INFORMATION child{};
    if (GetFileAttributesW(entry.c_str()) == INVALID_FILE_ATTRIBUTES ||
        !CreateProcessW(runtime.c_str(), command.data(), nullptr, nullptr, *args != 0,
                        DETACHED_PROCESS, nullptr, root.c_str(), &startup, &child)) {
        MessageBoxW(nullptr, L"无法启动程序，请完整解压发行包后重试。", L"NCM PixelBar Lyrics", MB_ICONERROR);
        return 1;
    }
    CloseHandle(child.hThread);
    CloseHandle(child.hProcess);
    return 0;
}
