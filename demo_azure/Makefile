all: build up
build:
	@docker compose build
up:
	@docker compose up -d
	@echo "\nhttp://localhost:8080/"
down:
	@docker compose down
re: down up
rebuild: down build up
clean:
	@docker compose down -v
status:
	@docker compose ps -a
seed:
	@docker compose exec -T database npm run seed

.PHONY: all build up down re rebuild clean status seed
