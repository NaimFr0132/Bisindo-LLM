"""Endpoint admin: login, kelola akun admin (owner), lihat semua percakapan, audit."""

from __future__ import annotations

from typing import Any, Callable

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from services import admin, conversations

router = APIRouter(prefix="/api/admin")
COOKIE = "isyara_admin"


class LoginRequest(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=256)


def current_user(isyara_admin: str | None = Cookie(default=None)) -> dict[str, str]:
    user = admin.session_user(isyara_admin)
    if user is None:
        raise HTTPException(status_code=401, detail="Silakan masuk sebagai admin")
    return user


def require(perm: str) -> Callable[..., dict[str, str]]:
    """Satu-satunya pemeriksaan izin: peran dipetakan ke izin di admin.ROLES."""

    def check(user: dict[str, str] = Depends(current_user)) -> dict[str, str]:
        if perm not in admin.ROLES.get(user["role"], set()):
            raise HTTPException(status_code=403, detail="Akses ditolak")
        return user

    return check


def _bad_request(exc: admin.AdminError) -> HTTPException:
    return HTTPException(status_code=400, detail=str(exc))


@router.post("/login")
def login(req: LoginRequest, request: Request, response: Response) -> dict[str, str]:
    try:
        token = admin.login(req.username, req.password)
    except admin.AdminError as exc:
        raise HTTPException(status_code=429 if exc.throttled else 401, detail=str(exc)) from exc
    response.set_cookie(
        COOKIE, token, httponly=True, samesite="strict",
        secure=request.url.scheme == "https", max_age=3600 * admin.config.ADMIN_SESSION_HOURS,
    )
    return admin.session_user(token)


@router.post("/logout")
def logout(response: Response, isyara_admin: str | None = Cookie(default=None)) -> dict[str, bool]:
    admin.logout(isyara_admin or "")
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.get("/me")
def me(user: dict[str, str] = Depends(current_user)) -> dict[str, Any]:
    return {**user, "permissions": sorted(admin.ROLES[user["role"]])}


@router.get("/users")
def users(_: dict = Depends(require("manage_admins"))) -> list[dict[str, Any]]:
    return admin.list_users()


@router.post("/users")
def create_admin(req: LoginRequest, user: dict = Depends(require("manage_admins"))) -> dict[str, bool]:
    try:
        admin.create_admin(user["username"], req.username, req.password)
    except admin.AdminError as exc:
        raise _bad_request(exc) from exc
    return {"ok": True}


@router.delete("/users/{username}")
def remove_user(username: str, user: dict = Depends(require("manage_admins"))) -> dict[str, bool]:
    try:
        admin.remove_user(user["username"], username)
    except admin.AdminError as exc:
        raise _bad_request(exc) from exc
    return {"ok": True}


@router.get("/conversations")
def all_conversations(_: dict = Depends(require("view_all"))) -> list[dict[str, Any]]:
    return conversations.list_every()


@router.get("/conversations/{conv_id}")
def view_conversation(conv_id: str, user: dict = Depends(require("view_all"))) -> dict[str, Any]:
    conv = conversations.get(conv_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Percakapan tidak ditemukan")
    admin.audit(user["username"], "view_conversation", conv_id)
    return conv


@router.get("/audit")
def audit(_: dict = Depends(require("manage_admins"))) -> list[dict[str, Any]]:
    return admin.read_audit()
