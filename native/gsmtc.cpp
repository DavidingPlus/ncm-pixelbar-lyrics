#define NOMINMAX
#include <windows.h>
#include <node_api.h>
#include <winrt/Windows.Media.Control.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Data.Json.h>
#include <atomic>
#include <vector>

using namespace winrt;
using namespace Windows::Media::Control;
using namespace Windows::Data::Json;
using Manager = GlobalSystemMediaTransportControlsSessionManager;
using Session = GlobalSystemMediaTransportControlsSession;
using namespace std::chrono_literals;

template<class T> auto result(T op) {
    if (op.wait_for(2s) == Windows::Foundation::AsyncStatus::Started) {
        op.Cancel();
        throw hresult_error(HRESULT_FROM_WIN32(ERROR_TIMEOUT));
    }
    return op.GetResults();
}

struct Watch {
    Session s;
    int token;
    std::shared_ptr<std::atomic<int>> changes = std::make_shared<std::atomic<int>>(0);
    Session::MediaPropertiesChanged_revoker media;
    JsonObject data;
    int cached = -1;
    Watch(Session v, int n) : s(v), token(n) {
        media = s.MediaPropertiesChanged(auto_revoke,[c=changes](auto&&,auto&&){ ++*c; });
    }
    JsonObject read() {
        auto num=[&](auto name,double x){ data.SetNamedValue(name,JsonValue::CreateNumberValue(x)); };
        auto str=[&](auto name,hstring const& x){ data.SetNamedValue(name,JsonValue::CreateStringValue(x)); };
        auto version=changes->load();
        if (cached!=version) {
            auto p=result(s.TryGetMediaPropertiesAsync());
            if(!p) throw hresult_error(E_PENDING);
            str(L"app",s.SourceAppUserModelId());
            str(L"title",p.Title());
            JsonArray genres;
            for(auto g:p.Genres()) genres.Append(JsonValue::CreateStringValue(g));
            data.SetNamedValue(L"genres",genres);
            cached=version;
        }
        auto info=s.GetPlaybackInfo();
        auto t=s.GetTimelineProperties();
        if(!info || !t) throw hresult_error(E_PENDING);
        if (version != changes->load()) throw hresult_error(E_PENDING);
        auto rate=info.PlaybackRate();
        num(L"token",token);
        num(L"status",int(info.PlaybackStatus())); num(L"rate",rate ? rate.Value() : 1);
        num(L"start",t.StartTime().count()/1e4); num(L"end",t.EndTime().count()/1e4);
        num(L"pos",t.Position().count()/1e4);
        num(L"utc",(t.LastUpdatedTime().time_since_epoch().count()-116444736000000000LL)/1e4);
        return data;
    }
};
struct Reader {
    Manager manager{nullptr};
    int next=0;
    std::vector<std::shared_ptr<Watch>> sessions;
    hstring snapshot() {
        if (!manager) manager=result(Manager::RequestAsync());
        JsonArray rows;
        decltype(sessions) live;
        for(auto s:manager.GetSessions()) {
            JsonObject row;
            try {
                auto app = s.SourceAppUserModelId();
                auto name = wcsrchr(app.c_str(), L'\\');
                if (_wcsicmp(name ? name+1 : app.c_str(), L"cloudmusic.exe")) continue;
                std::shared_ptr<Watch> w;
                for(auto& old:sessions) if (old->s==s) w=old;
                if(!w) w=std::make_shared<Watch>(s,++next);
                live.push_back(w);
                row=w->read();
            } catch(hresult_error const& e) {
                row.SetNamedValue(L"error",JsonValue::CreateNumberValue(e.code().value));
            }
            rows.Append(row);
        }
        sessions.swap(live);
        return rows.Stringify();
    }
};

napi_value invoke(napi_env env,napi_callback_info call){
    try {
        void* data{};
        napi_value ret{};
        if(napi_get_cb_info(env,call,nullptr,nullptr,nullptr,&data)!=napi_ok) throw hresult_invalid_argument();
        auto json=to_string(static_cast<Reader*>(data)->snapshot());
        if(napi_create_string_utf8(env,json.data(),json.size(),&ret)!=napi_ok) throw hresult_error(E_FAIL);
        return ret;
    } catch(...) {
        napi_throw_error(env,nullptr,("GSMTC HRESULT "+std::to_string(to_hresult().value)).c_str());
        return nullptr;
    }
}

bool bindWindows(napi_env env, napi_value fn);

NAPI_MODULE_INIT(){
    try {
        init_apartment(apartment_type::multi_threaded);
        auto p=std::make_unique<Reader>();
        napi_value fn{};
        if(napi_create_function(env,"gsm",NAPI_AUTO_LENGTH,invoke,p.get(),&fn)!=napi_ok ||
           !bindWindows(env,fn) ||
           napi_add_env_cleanup_hook(env,[](void* ptr){ delete static_cast<Reader*>(ptr); uninit_apartment(); },p.get())!=napi_ok)
            throw hresult_error(E_FAIL);
        p.release();
        return fn;
    } catch(...) {
        napi_throw_error(env,nullptr,("GSMTC init HRESULT "+std::to_string(to_hresult().value)).c_str());
        return nullptr;
    }
}
