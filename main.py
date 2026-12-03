import os
import json
from typing import Any
import uvicorn
from fastapi import FastAPI, Request
from openai import OpenAI
from pydantic import BaseModel
from starlette.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from datetime import datetime
import logging

from dotenv import load_dotenv

# 读取项目根目录 .env 中的配置；已存在的系统环境变量优先，不会被覆盖。
load_dotenv()

app = FastAPI(title="小安问答")
app.mount("/static", StaticFiles(directory="static"), name="static")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",)

if not os.path.exists("sessions"):
    os.mkdir("sessions")

#会话标识
def generate_session_id():
    base = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    sid = base
    i = 1
    # 同一秒内重复创建时避免覆盖已有文件
    while os.path.exists(f"sessions/{sid}.json"):
        sid = f"{base}_{i}"
        i += 1
    return sid

def get_session_file_name(session_id):
    return f"sessions/{session_id}.json"

class ApiResponse(BaseModel):
    code:int
    message:str
    data:Any

class ChatRequest(BaseModel):
    #session_id: str
    message:str

SYSTEM_PROMPT = """你是一名可靠的AI助理，名字叫小安，请你用专业可靠的语气回复用户的问题"""
#创建与ai大模型交互的客户端对象（DEEPSEEK_API_KEY 环境变量的名字，值就是Deep Seek的API_key）
client = OpenAI(api_key=os.environ.get('DEEPSEEK_API_KEY'),base_url="https://api.deepseek.com")

@app.get("/")
def root():
    logging.info("访问项目首页")
    return FileResponse("static/index.html")

#新建会话
@app.post("/api/sessions")
def create_session() -> ApiResponse:
    logging.info("创建会话")
    #1.生成会话标识（名字）
    session_id = generate_session_id()

    #2.组装会话信息保存到文件
    session_data = {
        "current_session": session_id,
        "messages":[]
    }
    with open(f"sessions/{session_id}.json", "w",encoding="utf-8") as f:
        json.dump(session_data, f,ensure_ascii=False,indent=2)

    #3.返回数据
    return ApiResponse(code=200,message="创建会话成功",data=session_id)


# 会话列表（前端侧栏渲染需要）
@app.get("/api/sessions")
def list_sessions():
    items = []
    for filename in os.listdir("sessions"):
        if not filename.endswith(".json"):
            continue
        sid = filename[:-5]          # 去掉 .json 后缀
        try:
            dt = datetime.strptime(sid[:19], "%Y-%m-%d_%H-%M-%S")
            created_at = dt.isoformat()
        except ValueError:
            created_at = datetime.now().isoformat()
        items.append({"current_session": sid, "created_at": created_at})
    items.sort(key=lambda x: x["created_at"], reverse=True)
    return {"code": 200, "message": "ok", "data": items}

# 读取单个会话（前端打开历史会话需要）
@app.get("/api/sessions/{session_id}")
def get_session(session_id: str):
    path = f"sessions/{session_id}.json"
    if not os.path.exists(path):
        return {"code": 404, "message": "会话不存在", "data": None}
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    return {"code": 200, "message": "ok", "data": data}

#与AI交互
@app.post("/api/sessions/{session_id}/messages")
def chat(session_id:str,request: ChatRequest) -> ApiResponse:
    logging.info(f"与Ai交互：{request.message}")

    #1，加载json文件中的会话数据
    session_path=get_session_file_name(session_id)
    with open(session_path, "r", encoding="utf-8") as f:
        session_data = json.load(f)

    #2.构建ai大模型交互的消息列表
    messages = [{"role":"system","content":SYSTEM_PROMPT}]
    for message in session_data["messages"]:
        messages.append(message)
    messages.append({"role":"user","content":request.message})
    logging.info(f"--->请求会话的信息：{messages}")

    #3.调用ai大模型 Deep Seek
    response = client.chat.completions.create(
        model="deepseek-flash",
        messages=messages,
        stream=False,
        reasoning_effort="high",
        extra_body={"thinking": {"type": "enabled"}},
    )

    #4.获取响应的数据
    ai_response = response.choices[0].message.content
    logging.info(f"<---AI大模型响应的数据：{ai_response}")

    #5.更新消息列表中的消息
    session_data["messages"].append({"role": "user", "content": request.message})
    session_data["messages"].append({"role": "assistant", "content": ai_response})
    logging.info(f"更新后的会话信息：{session_data}")

    #6.保存会话信息到json文件中
    with open(session_path, "w", encoding="utf-8") as f:
        json.dump(session_data, f, ensure_ascii=False, indent=2)

    #7.返回数据
    return ApiResponse(code=200, message="ok", data=session_data)

@app.delete("/api/sessions/{session_id}")
def delete_session(session_id: str) -> ApiResponse:
    session_file = get_session_file_name(session_id)
    if os.path.exists(session_file):
        os.remove(session_file)
    logging.info(f"删除指定对话{session_file}")
    return ApiResponse(code=200, message="删除成功", data=session_file)


@app.exception_handler(Exception)
def exception_handler(request: Request, exc: Exception):
    logging.error(f"处理异常，请求路径:{request.url},捕获到异常：{exc}")
    return JSONResponse(content={"code":500,"message":"服务器内部错误，请联系管理员","data":None})


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)