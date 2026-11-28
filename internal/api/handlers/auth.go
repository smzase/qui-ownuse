// Copyright (c) 2025-2026, s0up and the autobrr contributors.
// SPDX-License-Identifier: GPL-2.0-or-later

package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/alexedwards/scs/v2"
	"github.com/go-chi/chi/v5"
	"github.com/rs/zerolog/log"
	"golang.org/x/time/rate"

	"github.com/autobrr/qui/internal/auth"
	"github.com/autobrr/qui/internal/domain"
	"github.com/autobrr/qui/internal/models"
	"github.com/autobrr/qui/internal/qbittorrent"
)

type AuthHandler struct {
	authService    *auth.Service
	sessionManager *scs.SessionManager
	oidcHandler    *OIDCHandler
	config         *domain.Config
	instanceStore  *models.InstanceStore
	clientPool     *qbittorrent.ClientPool
	syncManager    *qbittorrent.SyncManager
	loginLimiter   *rate.Limiter
	loginMu        sync.Mutex
}

func newLoginLimiter() *rate.Limiter {
	return rate.NewLimiter(rate.Every(time.Minute/5), 5)
}

const maxCredentialsBodySize = 1 << 20

func requireJSON(w http.ResponseWriter, r *http.Request) bool {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		RespondError(w, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
		return false
	}
	return true
}

func renewSessionToken(ctx context.Context, sessionManager *scs.SessionManager) error {
	if err := sessionManager.RenewToken(ctx); err != nil {
		return errors.Join(err, sessionManager.Clear(ctx))
	}
	return nil
}

func NewAuthHandler(
	authService *auth.Service,
	sessionManager *scs.SessionManager, config *domain.Config,
	instanceStore *models.InstanceStore,
	clientPool *qbittorrent.ClientPool,
	syncManager *qbittorrent.SyncManager,
) (*AuthHandler, error) {
	h := &AuthHandler{
		authService:    authService,
		sessionManager: sessionManager,
		instanceStore:  instanceStore,
		clientPool:     clientPool,
		syncManager:    syncManager,
		config:         config,
		loginLimiter:   newLoginLimiter(),
	}

	if config.OIDCEnabled {
		oidcHandler, err := NewOIDCHandler(config, sessionManager, authService)
		if err != nil {
			return nil, fmt.Errorf("init OIDC handler: %w", err)
		}
		h.oidcHandler = oidcHandler
	}

	return h, nil
}

func (h *AuthHandler) GetOIDCHandler() *OIDCHandler {
	return h.oidcHandler
}

func (h *AuthHandler) rejectIfAuthDisabled(w http.ResponseWriter) bool {
	if h.config != nil && h.config.Live().IsAuthDisabled() {
		RespondError(w, http.StatusForbidden, "Endpoint disabled when authentication is disabled")
		return true
	}
	return false
}

type SetupRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type LoginRequest struct {
	Username   string `json:"username"`
	Password   string `json:"password"`
	RememberMe bool   `json:"remember_me"`
}

type ChangePasswordRequest struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

type switchUser struct {
	ID       int             `json:"id"`
	Username string          `json:"username"`
	Role     models.UserRole `json:"role"`
	Current  bool            `json:"current"`
}

type addSwitchUserRequest struct {
	Username  string `json:"username"`
	Password  string `json:"password"`
	SwitchNow bool   `json:"switchNow"`
}

type sessionUser struct {
	ID          int                     `json:"id"`
	Username    string                  `json:"username"`
	Role        models.UserRole         `json:"role"`
	Permissions []models.UserPermission `json:"permissions"`
}

type sessionStartedReply struct {
	Message string      `json:"message"`
	User    sessionUser `json:"user"`
}

type currentUserReply struct {
	ID          int                     `json:"id,omitzero"`
	Username    string                  `json:"username"`
	Role        models.UserRole         `json:"role,omitempty"`
	Permissions []models.UserPermission `json:"permissions,omitempty"`
	AuthMethod  string                  `json:"auth_method,omitempty"`
}

type validateReply struct {
	ID             int                     `json:"id,omitzero"`
	Username       string                  `json:"username"`
	Role           models.UserRole         `json:"role,omitempty"`
	Permissions    []models.UserPermission `json:"permissions,omitempty"`
	AuthMethod     string                  `json:"auth_method"`
	ProfilePicture string                  `json:"profile_picture"`
}

type setupRequiredReply struct {
	SetupRequired bool `json:"setupRequired"`
}

type createdAPIKeyReply struct {
	ID          int                 `json:"id"`
	Name        string              `json:"name"`
	Key         string              `json:"key"`
	CreatedAt   time.Time           `json:"createdAt"`
	Permissions []models.Permission `json:"permissions"`
	InstanceIDs []int               `json:"instanceIds"`
	Message     string              `json:"message"`
}

func (h *AuthHandler) Setup(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}

	if h.config != nil && h.config.Live().OIDCEnabled {
		RespondError(w, http.StatusForbidden, "Setup is disabled when OIDC is enabled")
		return
	}

	if !requireJSON(w, r) {
		return
	}

	complete, err := h.authService.IsSetupComplete(r.Context())
	if err != nil {
		log.Error().Err(err).Msg("Failed to check setup status")
		RespondError(w, http.StatusInternalServerError, "Failed to check setup status")
		return
	}

	if complete {
		RespondError(w, http.StatusBadRequest, "Setup already completed")
		return
	}

	var req SetupRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxCredentialsBodySize)).Decode(&req); err != nil {
		RespondError(w, http.StatusBadRequest, "Invalid request body")
		return
	}

	if req.Username == "" || req.Password == "" {
		RespondError(w, http.StatusBadRequest, "Username and password are required")
		return
	}

	user, err := h.authService.SetupUser(r.Context(), req.Username, req.Password)
	if err != nil {
		log.Error().Err(err).Msg("Failed to create user")
		RespondError(w, http.StatusInternalServerError, "Failed to create user")
		return
	}

	if err := renewSessionToken(r.Context(), h.sessionManager); err != nil {
		log.Error().Err(err).Msg("Failed to renew session token")
		RespondError(w, http.StatusInternalServerError, "Failed to create session")
		return
	}

	h.startSession(r.Context(), user, false)

	RespondJSON(w, r, http.StatusCreated, sessionStartedReply{
		Message: "Setup completed successfully",
		User:    authUserResponse(user),
	})
}

func (h *AuthHandler) warmSession(ctx context.Context, userID int, admin bool) {
	instances, err := h.instanceStore.ListForUser(ctx, userID, admin)
	if err != nil {
		log.Error().Err(err).Msg("Failed to list instances for session warming")
		return
	}

	var activeInstances []*models.Instance
	for _, instance := range instances {
		if !instance.IsActive {
			log.Debug().
				Int("instance_id", instance.ID).
				Str("instance_name", instance.Name).
				Msg("Skipping session warmup for disabled instance")
			continue
		}
		activeInstances = append(activeInstances, instance)
	}

	if len(activeInstances) == 0 {
		log.Debug().Msg("Skipping session warmup: no active instances")
		return
	}

	for _, instance := range activeInstances {
		inst := instance
		go func(inst *models.Instance) {
			warmCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
			defer cancel()

			_, err := h.clientPool.GetClientWithTimeout(warmCtx, inst.ID, 3*time.Second)
			if err != nil {
				log.Error().
					Int("instance_id", inst.ID).
					Str("instance_name", inst.Name).
					Err(err).
					Msg("Failed to warm instance connection")
				return
			}

			log.Debug().
				Int("instance_id", inst.ID).
				Str("instance_name", inst.Name).
				Msg("Successfully warmed instance connection")
		}(inst)
	}

	targetInstance := activeInstances[0]

	go func() {
		warmCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()

		_, err := h.syncManager.ListTorrents(warmCtx, qbittorrent.TorrentListView{
			InstanceID:         targetInstance.ID,
			Limit:              1,
			Sort:               "added_on",
			Order:              "desc",
			SidebarCounts:      true,
			WithHelperTorrents: true,
		})
		if err != nil {
			log.Error().
				Int("instance_id", targetInstance.ID).
				Err(err).
				Msg("Failed to prefetch torrents during session warming")
			return
		}

		log.Debug().
			Int("instance_id", targetInstance.ID).
			Msg("Successfully prefetched torrents during session warming")
	}()
}

var errTooManyLogins = errors.New("too many failed login attempts")

func (h *AuthHandler) checkPassword(ctx context.Context, username, password string) (*models.User, error) {
	h.loginMu.Lock()
	defer h.loginMu.Unlock()

	if h.loginLimiter.Tokens() < 1 {
		return nil, errTooManyLogins
	}
	user, err := h.authService.Login(ctx, username, password)
	if errors.Is(err, auth.ErrInvalidCredentials) {
		h.loginLimiter.Allow()
	}
	return user, err
}

func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}

	if !requireJSON(w, r) {
		return
	}

	var req LoginRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxCredentialsBodySize)).Decode(&req); err != nil {
		RespondError(w, http.StatusBadRequest, "Invalid request body")
		return
	}

	user, err := h.checkPassword(r.Context(), req.Username, req.Password)
	if err != nil {
		if errors.Is(err, errTooManyLogins) {
			RespondError(w, http.StatusTooManyRequests, "Too many failed login attempts, try again later")
			return
		}
		if errors.Is(err, auth.ErrInvalidCredentials) {
			RespondError(w, http.StatusUnauthorized, "Invalid credentials")
			return
		}
		if errors.Is(err, auth.ErrNotSetup) {
			RespondError(w, http.StatusPreconditionRequired, "Initial setup required")
			return
		}
		log.Error().Err(err).Msg("Login failed")
		RespondError(w, http.StatusInternalServerError, "Login failed")
		return
	}

	if err := renewSessionToken(r.Context(), h.sessionManager); err != nil {
		log.Error().Err(err).Msg("Failed to renew session token")
		RespondError(w, http.StatusInternalServerError, "Failed to create session")
		return
	}

	h.startSession(r.Context(), user, req.RememberMe)

	go h.warmSession( //nolint:gosec // G118: session warm-up must outlive the login request
		context.Background(),
		user.ID,
		user.Role == models.UserRoleAdmin,
	)

	RespondJSON(w, r, http.StatusOK, sessionStartedReply{
		Message: "Login successful",
		User:    authUserResponse(user),
	})
}

func (h *AuthHandler) Logout(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}

	if err := h.sessionManager.Destroy(r.Context()); err != nil {
		log.Error().Err(err).Msg("Failed to destroy session")
		RespondError(w, http.StatusInternalServerError, "Failed to logout")
		return
	}

	RespondJSON(w, r, http.StatusOK, map[string]string{
		"message": "Logged out successfully",
	})
}

func syntheticAdminResponse() currentUserReply {
	return currentUserReply{
		ID:         1,
		Role:       models.UserRoleAdmin,
		Username:   "admin",
		AuthMethod: "none",
	}
}

func (h *AuthHandler) GetCurrentUser(w http.ResponseWriter, r *http.Request) {
	if h.config != nil && h.config.Live().IsAuthDisabled() {
		RespondJSON(w, r, http.StatusOK, syntheticAdminResponse())
		return
	}

	authenticated := h.sessionManager.GetBool(r.Context(), "authenticated")
	if !authenticated {
		RespondError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}

	username := h.sessionManager.GetString(r.Context(), "username")
	if username == "" {
		RespondError(w, http.StatusInternalServerError, "Invalid session data")
		return
	}

	userID := h.sessionManager.GetInt(r.Context(), "user_id")
	authMethod := h.sessionManager.GetString(r.Context(), "auth_method")

	reply := currentUserReply{
		ID:         userID,
		Username:   username,
		AuthMethod: authMethod,
	}
	if user, err := h.authService.FindUser(r.Context(), username); err == nil {
		reply.Role = user.Role
		reply.Permissions = user.Permissions
	}

	RespondJSON(w, r, http.StatusOK, reply)
}

func (h *AuthHandler) Validate(w http.ResponseWriter, r *http.Request) {
	if h.config != nil && h.config.Live().IsAuthDisabled() {
		RespondJSON(w, r, http.StatusOK, syntheticAdminResponse())
		return
	}

	authenticated := h.sessionManager.GetBool(r.Context(), "authenticated")
	if !authenticated {
		RespondError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}

	username := h.sessionManager.GetString(r.Context(), "username")
	userID := h.sessionManager.GetInt(r.Context(), "user_id")
	authMethod := h.sessionManager.GetString(r.Context(), "auth_method")
	profilePicture := h.sessionManager.GetString(r.Context(), "profile_picture")

	reply := validateReply{
		Username:       username,
		AuthMethod:     authMethod,
		ProfilePicture: profilePicture,
	}
	if userID > 0 {
		reply.ID = userID
		if user, err := h.authService.GetUser(r.Context(), userID); err == nil {
			reply.Role = user.Role
			reply.Permissions = user.Permissions
		}
	}

	RespondJSON(w, r, http.StatusOK, reply)
}

func (h *AuthHandler) CheckSetupRequired(w http.ResponseWriter, r *http.Request) {
	if h.config != nil && (h.config.Live().IsAuthDisabled() || h.config.Live().OIDCEnabled) {
		RespondJSON(w, r, http.StatusOK, setupRequiredReply{SetupRequired: false})
		return
	}

	complete, err := h.authService.IsSetupComplete(r.Context())
	if err != nil {
		log.Error().Err(err).Msg("Failed to check setup status")
		RespondError(w, http.StatusInternalServerError, "Failed to check setup status")
		return
	}

	RespondJSON(w, r, http.StatusOK, setupRequiredReply{SetupRequired: !complete})
}

func (h *AuthHandler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}

	var req ChangePasswordRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		RespondError(w, http.StatusBadRequest, "Invalid request body")
		return
	}

	userID := currentUserID(r)
	if err := h.authService.ChangePasswordForUser(r.Context(), userID, req.CurrentPassword, req.NewPassword); err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			RespondError(w, http.StatusUnauthorized, "Invalid current password")
			return
		}
		log.Error().Err(err).Msg("Failed to change password")
		RespondError(w, http.StatusInternalServerError, "Failed to change password")
		return
	}

	err := h.sessionManager.Iterate(r.Context(), func(ctx context.Context) error {
		if h.sessionManager.GetInt(ctx, "user_id") == userID {
			return h.sessionManager.Destroy(ctx)
		}
		return nil
	})
	if err == nil {
		err = h.sessionManager.Destroy(r.Context())
	}
	if err != nil {
		log.Error().Err(err).Msg("Failed to end sessions after password change")
		RespondError(w, http.StatusInternalServerError, "Password changed, but ending sessions failed")
		return
	}

	RespondJSON(w, r, http.StatusOK, map[string]string{
		"message": "Password changed successfully",
	})
}

func authUserResponse(user *models.User) sessionUser {
	return sessionUser{
		ID:          user.ID,
		Username:    user.Username,
		Role:        user.Role,
		Permissions: user.Permissions,
	}
}

func (h *AuthHandler) startSession(ctx context.Context, user *models.User, rememberMe bool) {
	h.sessionManager.Put(ctx, "authenticated", true)
	h.sessionManager.Put(ctx, "user_id", user.ID)
	h.sessionManager.Put(ctx, "username", user.Username)
	h.sessionManager.Put(ctx, "auth_method", "password")
	h.sessionManager.RememberMe(ctx, rememberMe)
}

func (h *AuthHandler) requireSession(w http.ResponseWriter, r *http.Request) bool {
	if h.sessionManager.GetBool(r.Context(), "authenticated") {
		return true
	}
	RespondError(w, http.StatusUnauthorized, "Session authentication required")
	return false
}

func (h *AuthHandler) ListSwitchUsers(w http.ResponseWriter, r *http.Request) {
	if !h.requireSession(w, r) {
		return
	}
	currentID := currentUserID(r)
	current, err := h.authService.GetUser(r.Context(), currentID)
	if err != nil {
		RespondError(w, http.StatusUnauthorized, "Not authenticated")
		return
	}

	if isAdmin(r) {
		accounts, err := h.authService.ListUsers(r.Context())
		if err != nil {
			RespondError(w, http.StatusInternalServerError, "Failed to list users")
			return
		}
		response := make([]switchUser, 0, len(accounts))
		for _, account := range accounts {
			response = append(response, switchUser{
				ID: account.ID, Username: account.Username, Role: account.Role,
				Current: account.ID == currentID,
			})
		}
		RespondJSON(w, r, http.StatusOK, response)
		return
	}

	RespondJSON(w, r, http.StatusOK, []switchUser{{
		ID: current.ID, Username: current.Username, Role: current.Role, Current: true,
	}})
}

func (h *AuthHandler) AddSwitchUser(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}
	if !h.requireSession(w, r) || !requireJSON(w, r) {
		return
	}

	var req addSwitchUserRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil || req.Username == "" || req.Password == "" {
		RespondError(w, http.StatusBadRequest, "Username and password are required")
		return
	}
	user, err := h.checkPassword(r.Context(), req.Username, req.Password)
	if err != nil {
		if errors.Is(err, errTooManyLogins) {
			RespondError(w, http.StatusTooManyRequests, "Too many failed login attempts, try again later")
			return
		}
		if errors.Is(err, auth.ErrInvalidCredentials) {
			RespondError(w, http.StatusUnauthorized, "Invalid credentials")
			return
		}
		RespondError(w, http.StatusInternalServerError, "Failed to verify credentials")
		return
	}

	if req.SwitchNow {
		if err := renewSessionToken(r.Context(), h.sessionManager); err != nil {
			log.Error().Err(err).Msg("Failed to renew session token")
			RespondError(w, http.StatusInternalServerError, "Failed to create session")
			return
		}
		h.startSession(r.Context(), user, true)
		go h.warmSession(context.Background(), user.ID, user.Role == models.UserRoleAdmin) //nolint:gosec,contextcheck // session warm-up must outlive the request
	}

	RespondJSON(w, r, http.StatusOK, authUserResponse(user))
}

type APIKeyRequest struct {
	Name        string              `json:"name"`
	Permissions []models.Permission `json:"permissions"`
	InstanceIDs []int               `json:"instanceIds"`
}

func (req *APIKeyRequest) validate() string {
	if req.Name == "" {
		return "API key name is required"
	}
	if err := models.ValidatePermissions(req.Permissions); err != nil {
		return err.Error()
	}
	if slices.ContainsFunc(req.InstanceIDs, func(id int) bool { return id < 1 }) {
		return "API key instance limit holds an invalid instance id"
	}
	return ""
}

func (h *AuthHandler) refuseUnknownLimitInstance(w http.ResponseWriter, r *http.Request, keyID int, limit []int) bool {
	if len(limit) == 0 {
		return false
	}
	instances, err := h.instanceStore.ListForUser(r.Context(), currentUserID(r), isAdmin(r))
	var keys []*models.APIKey
	if err == nil && keyID > 0 {
		keys, err = h.authService.ListAPIKeysForUser(r.Context(), currentUserID(r), isAdmin(r))
	}
	if err != nil {
		log.Error().Err(err).Msg("Failed to check API key instance limit")
		RespondError(w, http.StatusInternalServerError, "Failed to check API key instance limit")
		return true
	}
	known := make(map[int]bool, len(instances))
	for _, inst := range instances {
		known[inst.ID] = true
	}
	if i := slices.IndexFunc(keys, func(key *models.APIKey) bool { return key.ID == keyID }); i >= 0 {
		for _, id := range keys[i].InstanceIDs {
			known[id] = true
		}
	}
	if slices.ContainsFunc(limit, func(id int) bool { return !known[id] }) {
		RespondError(w, http.StatusBadRequest, "API key instance limit holds an id that is not an instance")
		return true
	}
	return false
}

func (h *AuthHandler) CreateAPIKey(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}

	var req APIKeyRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		RespondError(w, http.StatusBadRequest, "Invalid request body")
		return
	}

	if msg := req.validate(); msg != "" {
		RespondError(w, http.StatusBadRequest, msg)
		return
	}
	if h.refuseUnknownLimitInstance(w, r, 0, req.InstanceIDs) {
		return
	}

	rawKey, apiKey, err := h.authService.CreateAPIKeyForUser(r.Context(), currentUserID(r), req.Name, req.Permissions, req.InstanceIDs)
	if err != nil {
		log.Error().Err(err).Msg("Failed to create API key")
		RespondError(w, http.StatusInternalServerError, "Failed to create API key")
		return
	}

	RespondJSON(w, r, http.StatusCreated, createdAPIKeyReply{
		ID:          apiKey.ID,
		Name:        apiKey.Name,
		Key:         rawKey,
		CreatedAt:   apiKey.CreatedAt,
		Permissions: apiKey.Permissions,
		InstanceIDs: apiKey.InstanceIDs,
		Message:     "Save this key securely - it will not be shown again",
	})
}

func (h *AuthHandler) UpdateAPIKey(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}

	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		RespondError(w, http.StatusBadRequest, "Invalid API key ID")
		return
	}

	var req APIKeyRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		RespondError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if msg := req.validate(); msg != "" {
		RespondError(w, http.StatusBadRequest, msg)
		return
	}
	if h.refuseUnknownLimitInstance(w, r, id, req.InstanceIDs) {
		return
	}

	apiKey, err := h.authService.UpdateAPIKeyForUser(r.Context(), id, currentUserID(r), isAdmin(r), req.Name, req.Permissions, req.InstanceIDs)
	if errors.Is(err, models.ErrAPIKeyNotFound) {
		RespondError(w, http.StatusNotFound, "API key not found")
		return
	}
	if err != nil {
		log.Error().Err(err).Int("id", id).Msg("Failed to update API key")
		RespondError(w, http.StatusInternalServerError, "Failed to update API key")
		return
	}

	RespondJSON(w, r, http.StatusOK, apiKey)
}

func (h *AuthHandler) ListAPIKeys(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}

	keys, err := h.authService.ListAPIKeysForUser(r.Context(), currentUserID(r), isAdmin(r))
	if err != nil {
		log.Error().Err(err).Msg("Failed to list API keys")
		RespondError(w, http.StatusInternalServerError, "Failed to list API keys")
		return
	}

	RespondJSON(w, r, http.StatusOK, keys)
}

func (h *AuthHandler) DeleteAPIKey(w http.ResponseWriter, r *http.Request) {
	if h.rejectIfAuthDisabled(w) {
		return
	}

	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		RespondError(w, http.StatusBadRequest, "API key ID is required")
		return
	}

	id, err := strconv.Atoi(idStr)
	if err != nil {
		RespondError(w, http.StatusBadRequest, "Invalid API key ID")
		return
	}

	if err := h.authService.DeleteAPIKeyForUser(r.Context(), id, currentUserID(r), isAdmin(r)); err != nil {
		if errors.Is(err, models.ErrAPIKeyNotFound) {
			RespondError(w, http.StatusNotFound, "API key not found")
			return
		}
		log.Error().Err(err).Msg("Failed to delete API key")
		RespondError(w, http.StatusInternalServerError, "Failed to delete API key")
		return
	}

	RespondJSON(w, r, http.StatusOK, map[string]string{
		"message": "API key deleted successfully",
	})
}
