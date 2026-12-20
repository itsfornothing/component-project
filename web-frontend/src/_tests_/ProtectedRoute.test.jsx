import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { ProtectedRoute } from "../components/ProtectedRoute.jsx";
import AuthContext from "../context/AuthContext.jsx";

// Helper: render a ProtectedRoute inside a MemoryRouter with a fake auth context
function renderWithAuth(
  { isAuthenticated, user, initialPath = "/protected" },
  roles = [],
) {
  const authValue = {
    isAuthenticated,
    user,
    token: isAuthenticated ? "fake-token" : null,
    login: vi.fn(),
    logout: vi.fn(),
  };

  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route
            path="/protected"
            element={
              <ProtectedRoute roles={roles}>
                <div>Protected Content</div>
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<div>Login Page</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("ProtectedRoute", () => {
  describe("unauthenticated user", () => {
    it("redirects to /login when user is not authenticated", () => {
      renderWithAuth({ isAuthenticated: false, user: null });
      expect(screen.getByText("Login Page")).toBeInTheDocument();
      expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
    });
  });

  describe("authenticated user — no role restriction", () => {
    it("renders children when authenticated and no roles required", () => {
      renderWithAuth(
        { isAuthenticated: true, user: { sub: "1", role: "citizen" } },
        [],
      );
      expect(screen.getByText("Protected Content")).toBeInTheDocument();
    });

    it("renders children for officer when no roles required", () => {
      renderWithAuth(
        { isAuthenticated: true, user: { sub: "2", role: "officer" } },
        [],
      );
      expect(screen.getByText("Protected Content")).toBeInTheDocument();
    });
  });

  describe("authenticated user — role restriction", () => {
    it("renders children when user role is in allowed roles list", () => {
      renderWithAuth(
        { isAuthenticated: true, user: { sub: "1", role: "citizen" } },
        ["citizen"],
      );
      expect(screen.getByText("Protected Content")).toBeInTheDocument();
    });

    it("renders 403 page when user role is not in allowed roles list", () => {
      renderWithAuth(
        { isAuthenticated: true, user: { sub: "2", role: "officer" } },
        ["citizen"],
      );
      expect(screen.getByText(/403/)).toBeInTheDocument();
      expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
    });

    it("renders 403 page when citizen tries to access admin-only route", () => {
      renderWithAuth(
        { isAuthenticated: true, user: { sub: "1", role: "citizen" } },
        ["admin"],
      );
      expect(screen.getByText(/403/)).toBeInTheDocument();
      expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
    });

    it("renders children when admin accesses admin+officer route", () => {
      renderWithAuth(
        { isAuthenticated: true, user: { sub: "3", role: "admin" } },
        ["officer", "admin"],
      );
      expect(screen.getByText("Protected Content")).toBeInTheDocument();
    });

    it("renders 403 page when citizen tries to access officer+admin route", () => {
      renderWithAuth(
        { isAuthenticated: true, user: { sub: "1", role: "citizen" } },
        ["officer", "admin"],
      );
      expect(screen.getByText(/403/)).toBeInTheDocument();
    });
  });
});
