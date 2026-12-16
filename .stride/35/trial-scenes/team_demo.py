"""Seed a self-contained, offline team-work example through the trial server API."""
import time
import uuid

import preview


def create_review_demo(registration, home, template):
    project = home / "project"
    nonce = uuid.uuid4().hex
    now = int(time.time() * 1000)
    info = {**template, "id": "ses_" + nonce, "title": "审查改动"}
    messages = [
        {"id": "msg_" + nonce + "1", "type": "user",
         "text": "请整理本周项目周报，更新客户和内部进度，并梳理风险与后续计划。",
         "time": {"created": now}},
        {"id": "msg_" + nonce + "2", "type": "assistant", "agent": "build",
         "model": {"providerID": "bean-test", "id": "bean-chat"},
         "content": [{"type": "text", "text": "已整理周报和项目进度。打开右侧工作区的「审查」，可以检查 5 项未提交改动：客户进度、内部进度、示例周报、删除旧计划和新增风险清单。"}],
         "time": {"created": now + 1, "completed": now + 1}},
    ]
    return preview.request(registration, project, "/api/experimental/session/import", {
        "info": info, "messages": messages, "location": {"directory": str(project)},
    })["data"]


def create_team_demo(registration, home, template):
    project = home / "project"

    def post(path, body):
        return preview.request(registration, project, path, body)["data"]

    nonce = uuid.uuid4().hex
    parent = "ses_" + nonce + "a"
    child = "ses_" + nonce + "b"
    now = int(time.time() * 1000)
    model = {"providerID": "bean-test", "id": "bean-chat"}
    todos = [
        {"content": "整理本周完成的工作", "status": "completed"},
        {"content": "汇总项目风险与需要确认的事项", "status": "in_progress"},
        {"content": "拟定下周工作计划", "status": "pending"},
    ]

    def message_id(number):
        return "msg_" + nonce + str(number)

    def tool(name, number, input, output, metadata=None):
        return {
            "type": "tool", "id": "demo_" + str(number), "name": name,
            "state": {"status": "completed", "input": input,
                      "content": [{"type": "text", "text": output}], "metadata": metadata or {}},
            "time": {"created": now + number, "ran": now + number, "completed": now + number},
        }

    def assistant(number, content, agent="build"):
        return {"id": message_id(number), "type": "assistant", "agent": agent, "model": model,
                "content": content, "time": {"created": now + number, "completed": now + number}}

    info = {**template, "id": parent, "title": "子智能体与任务 · 周报整理"}
    messages = [
        {"id": message_id(1), "type": "user", "text": "请整理本周项目周报，并请子智能体梳理风险和下周计划。", "time": {"created": now + 1}},
        assistant(2, [
            {"type": "text", "text": "我会先整理工作进展，再请子智能体梳理风险与下周计划。"},
            tool("todowrite", 3, {"todos": todos}, "已更新任务清单。", {"todos": todos}),
            tool("subagent", 4, {"agent": "explore", "description": "梳理项目风险与下周计划", "prompt": "整理本周项目风险，并提出下周计划。"},
                 "已整理风险与下周计划。", {"sessionID": child}),
        ]),
        assistant(5, [{"type": "text", "text": "本周已完成示例工作的整理。子智能体归纳了客户反馈时间尚未确定的风险，并建议下周确认反馈时间、完成需求评审。可点击上方子智能体查看详情，展开任务清单查看各项进度。"}]),
    ]
    post("/api/experimental/session/import", {"info": info, "messages": messages, "location": {"directory": str(project)}})
    child_info = {**template, "id": child, "parentID": parent, "title": "梳理项目风险与下周计划", "agent": "explore"}
    child_messages = [
        {"id": message_id(6), "type": "user", "text": "请整理本周项目风险，并提出下周计划。", "time": {"created": now + 6}},
        assistant(7, [{"type": "text", "text": "风险：客户反馈时间尚未确定，可能影响后续排期。\n\n下周计划：\n1. 与客户确认反馈时间。\n2. 完成需求清单评审。\n3. 根据反馈更新交付计划。"}], "explore"),
    ]
    post("/api/experimental/session/import", {"info": child_info, "messages": child_messages, "location": {"directory": str(project)}})
    return parent
