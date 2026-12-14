def test_root_and_health(client):
    assert client.get("/").status_code == 200
    assert client.get("/api/v1/health/").json()["status"] == "healthy"
